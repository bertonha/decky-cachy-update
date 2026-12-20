"""A `cachy-update` run: its process, its pseudo-terminal and how to stop it."""

import asyncio
import codecs
import contextlib
import fcntl
import os
import pty
import re
import signal
import struct
import termios
from collections.abc import Callable
from typing import Literal

import decky
from cachy_update.inhibitor import SleepInhibitor
from cachy_update.screen import Screen

TERM_ROWS = 30
TERM_COLS = 80
READ_CHUNK_SIZE = 65536
# pacman finishes the package it is on before honouring Ctrl-C, so it gets longer
# than the signals that follow.
INTERRUPT_GRACE_SECONDS = 15.0
KILL_GRACE_SECONDS = 5.0
STOP_POLL_SECONDS = 0.1
# Progress bars redraw many times a second; the frontend needn't hear of each one.
OUTPUT_INTERVAL_SECONDS = 0.1
# Nothing announces a change of terminal modes, so they have to be polled.
PROMPT_POLL_SECONDS = 0.25

# A trailing escape sequence that the next read will complete. Holding it back
# keeps a sequence split across two reads from leaking into the output.
INCOMPLETE_TAIL = re.compile(r"\x1B(?:\[[0-?]*[ -/]*|[ -/]+|[\]PX^_][^\x07\x1B]{0,4096}\x1B?)?\Z")

# Steam injects these into the plugin's environment and they break pacman/sudo.
STRIPPED_ENV_VARS = ("LD_LIBRARY_PATH", "LD_LIBRARY_PATH_ORIG", "LD_PRELOAD")

# "password", or "key" for a single key press. cachy-update only waits for a key before
# it has installed anything or once it's done: 'Press "enter" to continue' after news
# and 'Press "enter" to quit'.
Prompt = Literal["password", "key"]


def _runtime_dir(env: dict[str, str]) -> str:
    """Pick a writable XDG_RUNTIME_DIR for the child.

    cachy-update >= 4.4.1 keeps its temporary files in "$XDG_RUNTIME_DIR/arch-update",
    so an unset variable makes it fail with "mkdir: cannot create directory
    '/arch-update': Permission denied". Steam does not always hand the plugin a
    runtime dir, so fall back to the user's own one and then to the plugin's.
    """
    candidates = (
        env.get("XDG_RUNTIME_DIR"),
        f"/run/user/{os.getuid()}",
        decky.DECKY_PLUGIN_RUNTIME_DIR,
    )
    for path in candidates:
        if path and os.path.isdir(path) and os.access(path, os.W_OK):
            return path
    return decky.DECKY_PLUGIN_RUNTIME_DIR


def _detect_prompt(local_modes: int) -> Prompt | None:
    """Tell from the terminal's modes what kind of input the run is waiting for.

    Only silent prompts can be told apart: one that shows what's typed looks the same
    as a run that isn't waiting for anything.
    """
    if local_modes & termios.ECHO:
        return None
    # sudo turns echo off while a command runs too, but then passes Ctrl-C on as well.
    if not local_modes & termios.ISIG:
        return None
    # Both bash waiting for a single key and newer versions of sudo read key by key
    # rather than by line, but only bash leaves IEXTEN on.
    if not local_modes & termios.ICANON and local_modes & termios.IEXTEN:
        return "key"
    return "password"


class Session:
    """A single run attached to a pseudo-terminal.

    `on_output` gets the lines that changed, as described by Screen.take_update(),
    `on_prompt` what kind of input the run is waiting for, if that can be told, and
    `on_exit` the exit code. None of them is called once close() has been.
    """

    def __init__(
        self,
        proc: asyncio.subprocess.Process,
        master_fd: int,
        on_output: Callable[[int, int, list[str]], None],
        on_prompt: Callable[[Prompt | None], None],
        on_exit: Callable[[int], None],
    ) -> None:
        self.proc = proc
        self.master_fd = master_fd
        self.screen = Screen()
        self.reading = False
        self.monitor: asyncio.Task[None] | None = None
        self.prompt: Prompt | None = None
        self._on_output = on_output
        self._on_prompt = on_prompt
        self._on_exit = on_exit
        self._closing = False
        self._pending_output: asyncio.TimerHandle | None = None
        self._prompt_poll: asyncio.TimerHandle | None = None
        self._inhibitor = SleepInhibitor()
        self._decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
        self._carry = ""

    @classmethod
    async def spawn(
        cls,
        command: str,
        on_output: Callable[[int, int, list[str]], None],
        on_prompt: Callable[[Prompt | None], None],
        on_exit: Callable[[int], None],
    ) -> "Session":
        env = {k: v for k, v in os.environ.items() if k not in STRIPPED_ENV_VARS}
        env["XDG_RUNTIME_DIR"] = _runtime_dir(env)
        # Lets tools that check $TERM (rather than just isatty) emit colors.
        env.setdefault("TERM", "xterm-256color")
        env.pop("NO_COLOR", None)
        master_fd, slave_fd = pty.openpty()

        def attach_controlling_tty() -> None:
            # Runs in the forked child before exec. Giving it its own session with
            # the pty as controlling terminal lets sudo prompt on /dev/tty, and
            # makes the whole process tree killable as a single process group.
            os.setsid()
            fcntl.ioctl(slave_fd, termios.TIOCSCTTY, 0)
            # An ignored SIGINT is inherited across exec, and would make the run
            # deaf to the Ctrl-C that stop() relies on.
            signal.signal(signal.SIGINT, signal.SIG_DFL)

        try:
            fcntl.ioctl(
                slave_fd,
                termios.TIOCSWINSZ,
                struct.pack("HHHH", TERM_ROWS, TERM_COLS, 0, 0),
            )
            proc = await asyncio.create_subprocess_exec(
                "/bin/bash",
                "-c",
                command,
                stdin=slave_fd,
                stdout=slave_fd,
                stderr=slave_fd,
                env=env,
                close_fds=True,
                preexec_fn=attach_controlling_tty,
            )
        except Exception:
            os.close(master_fd)
            raise
        finally:
            os.close(slave_fd)

        os.set_blocking(master_fd, False)
        session = cls(proc, master_fd, on_output, on_prompt, on_exit)
        session.reading = True
        asyncio.get_running_loop().add_reader(master_fd, session._on_readable)
        session._poll_prompt()
        await session._inhibitor.acquire(env)
        session.monitor = asyncio.create_task(session._monitor())
        return session

    @property
    def running(self) -> bool:
        return self.proc.returncode is None

    def write(self, text: str) -> None:
        os.write(self.master_fd, text.encode("utf-8"))

    def feed(self, data: bytes) -> None:
        """Apply one read to the screen."""
        text = self._carry + self._decoder.decode(data)
        self._carry = ""
        if tail := INCOMPLETE_TAIL.search(text):
            self._carry = text[tail.start() :]
            text = text[: tail.start()]
        self.screen.feed(text)

    async def close(self) -> bool:
        """Release the session, stopping it if needed.

        Returns False if some of its processes outlived every attempt to stop them.
        """
        self._closing = True
        stopped = await self._stop() if self.running else True

        # Only now: a process blocked writing to an undrained pty can't exit.
        self._stop_reading()
        if self._pending_output is not None:
            self._pending_output.cancel()

        if self.monitor is not None:
            if self.running:
                self.monitor.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.monitor

        with contextlib.suppress(OSError):
            os.close(self.master_fd)
        return stopped

    # ------------------------------------------------------------------- output

    def _on_readable(self) -> None:
        try:
            data = os.read(self.master_fd, READ_CHUNK_SIZE)
        except BlockingIOError:
            return
        except OSError:
            # EIO on Linux once the last slave fd is gone, i.e. the child exited.
            data = b""

        if data:
            self.feed(data)
            if self._pending_output is None:
                self._pending_output = asyncio.get_running_loop().call_later(
                    OUTPUT_INTERVAL_SECONDS, self._report_output
                )
        else:
            self._report_output()
            self._stop_reading()

    def _report_output(self) -> None:
        if self._pending_output is not None:
            self._pending_output.cancel()
            self._pending_output = None
        if self._closing:
            return
        if update := self.screen.take_update():
            self._on_output(*update)

    def _stop_reading(self) -> None:
        if not self.reading:
            return
        self.reading = False
        if self._prompt_poll is not None:
            self._prompt_poll.cancel()
        asyncio.get_running_loop().remove_reader(self.master_fd)

    def _poll_prompt(self) -> None:
        """Notice when the run starts or stops waiting for input."""
        self._prompt_poll = asyncio.get_running_loop().call_later(
            PROMPT_POLL_SECONDS, self._poll_prompt
        )
        try:
            local_modes = termios.tcgetattr(self.master_fd)[3]
        except termios.error:
            return
        prompt = _detect_prompt(local_modes)
        if prompt != self.prompt:
            self.prompt = prompt
            if not self._closing:
                self._on_prompt(prompt)

    async def _monitor(self) -> None:
        """Reap the child so `returncode` is set, and report that it ended."""
        try:
            code = await self.proc.wait()
            decky.logger.info("Session exited with code %s", code)
            # A session being closed is not an exit worth reporting.
            if not self._closing:
                self._on_exit(code)
        finally:
            await self._inhibitor.release()

    # ----------------------------------------------------------------- stopping

    async def _stop(self) -> bool:
        # Ctrl-C goes first because the terminal delivers it: unlike our own
        # signals it reaches sudo and pacman, which run as root, and pacman
        # responds by stopping cleanly between packages.
        with contextlib.suppress(OSError):
            os.write(self.master_fd, b"\x03")
        if await self.wait_gone(INTERRUPT_GRACE_SECONDS):
            return True

        for sig in (signal.SIGTERM, signal.SIGKILL):
            decky.logger.warning("Session still running, sending %s", sig.name)
            self.signal_group(sig)
            if await self.wait_gone(KILL_GRACE_SECONDS):
                return True

        decky.logger.error("Session processes are still running after SIGKILL")
        return False

    async def wait_gone(self, timeout: float) -> bool:
        """Wait for the whole process group to exit, not just the shell leading it."""
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout
        while self.running or self._group_alive():
            if loop.time() >= deadline:
                return False
            await asyncio.sleep(STOP_POLL_SECONDS)
        return True

    def _group_alive(self) -> bool:
        try:
            os.killpg(self.proc.pid, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            # Only processes we may not signal are left, i.e. root's.
            return True
        return True

    def signal_group(self, sig: signal.Signals) -> None:
        # The child is a session leader, so its pid is the group's id, and stays
        # so for any processes that outlive it.
        try:
            os.killpg(self.proc.pid, sig)
        except (ProcessLookupError, PermissionError) as e:
            decky.logger.warning("Could not signal process group: %s", e)
