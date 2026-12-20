"""Keeps the system awake while an update runs."""

import asyncio
import contextlib

import decky

# logind only lets processes belonging to a user's login block sleep. Decky runs as
# a system service, so the request goes through the user's own systemd instead. `cat`
# holds it until its stdin closes, which also happens if the plugin dies.
INHIBIT_COMMAND = (
    "systemd-run",
    "--user",
    "--quiet",
    "--collect",
    "--pipe",
    "systemd-inhibit",
    "--what=idle:sleep",
    "--who=CachyOS Update",
    "--why=A system update is running",
    "cat",
)
RELEASE_TIMEOUT_SECONDS = 2.0


class SleepInhibitor:
    """Best effort: an update is never held up or stopped by a failure to inhibit."""

    def __init__(self) -> None:
        self._proc: asyncio.subprocess.Process | None = None
        self._watcher: asyncio.Task[None] | None = None
        self._released = False

    async def acquire(self, env: dict[str, str]) -> None:
        try:
            self._proc = await asyncio.create_subprocess_exec(
                *INHIBIT_COMMAND,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.PIPE,
                env=env,
            )
        except OSError as e:
            decky.logger.warning("Could not block sleep: %s", e)
            return
        self._watcher = asyncio.create_task(self._watch(self._proc))

    async def release(self) -> None:
        self._released = True
        if self._proc is None or self._watcher is None:
            return
        if self._proc.stdin is not None:
            self._proc.stdin.close()
        try:
            await asyncio.wait_for(asyncio.shield(self._watcher), RELEASE_TIMEOUT_SECONDS)
        except TimeoutError:
            with contextlib.suppress(ProcessLookupError):
                self._proc.kill()

    async def _watch(self, proc: asyncio.subprocess.Process) -> None:
        assert proc.stderr is not None
        error = (await proc.stderr.read()).decode(errors="replace").strip()
        code = await proc.wait()
        if not self._released:
            decky.logger.warning("Sleep is not blocked (code %d): %s", code, error)
