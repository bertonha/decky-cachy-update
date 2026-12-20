import asyncio
from typing import Any

import decky
from cachy_update.session import Prompt, Session

# The only command this plugin is allowed to run. The frontend deliberately has
# no say in it, so nothing that reaches the plugin's IPC can choose the command.
UPDATE_COMMAND = "cachy-update"

# Pushed to the frontend; it keeps its own copy of the transcript and reconciles
# against get_state() whenever a run fails or an update doesn't fit its copy.
EVENT_START = "cachy_update/start"
EVENT_OUTPUT = "cachy_update/output"
EVENT_PROMPT = "cachy_update/prompt"
EVENT_EXIT = "cachy_update/exit"

# Reported when the command could not be run at all, as a shell would.
EXIT_NOT_STARTED = 127


class Plugin:
    _session: Session | None
    _emits: set[asyncio.Task[None]]
    # Serializes starting and stopping, so a run can't start while the previous
    # one is still shutting down.
    _lock: asyncio.Lock
    _starting: bool

    async def _main(self) -> None:
        self._session = None
        self._emits = set()
        self._lock = asyncio.Lock()
        self._starting = False
        decky.logger.info("CachyOS Update plugin loaded")

    # ---------------------------------------------------------------- frontend API

    async def start_session(self) -> dict[str, Any]:
        if self._starting or (self._session is not None and self._session.running):
            return {"started": False}
        # Announced and reflected in get_state() right away, as starting may have to
        # wait for the previous run to stop.
        self._starting = True
        self._spawn_emit(EVENT_START)
        try:
            async with self._lock:
                await self._end_session()
                self._session = await Session.spawn(
                    UPDATE_COMMAND, self._on_output, self._on_prompt, self._on_exit
                )
        except Exception:
            self._spawn_emit(EVENT_EXIT, EXIT_NOT_STARTED)
            raise
        finally:
            self._starting = False
        decky.logger.info("Session started: %s (pid %d)", UPDATE_COMMAND, self._session.proc.pid)
        return {"started": True}

    async def get_state(self) -> dict[str, Any]:
        """Full current state, used by the frontend to sync on mount and after exit."""
        session = self._session
        if session is None or self._starting:
            return {
                "first": 0,
                "lines": [],
                "running": self._starting,
                "prompt": None,
                "exit_code": None,
            }
        return {
            "first": session.screen.first,
            "lines": session.screen.render(),
            "running": session.running,
            "prompt": session.prompt,
            "exit_code": session.proc.returncode,
        }

    async def send_input(self, text: str) -> dict[str, Any]:
        session = self._session
        if session is None or not session.running:
            return {"ok": False}
        try:
            session.write(text)
        except OSError as e:
            decky.logger.error("send_input failed: %s", e)
            return {"ok": False}
        return {"ok": True}

    async def kill_session(self) -> dict[str, Any]:
        async with self._lock:
            return {"ok": await self._end_session()}

    async def log_error(self, error: str) -> None:
        decky.logger.error("FRONTEND: %s", error)

    # ---------------------------------------------------------------- internals

    def _on_output(self, first: int, start: int, lines: list[str]) -> None:
        self._spawn_emit(EVENT_OUTPUT, first, start, lines)

    def _on_prompt(self, prompt: Prompt | None) -> None:
        self._spawn_emit(EVENT_PROMPT, prompt)

    def _on_exit(self, code: int) -> None:
        self._spawn_emit(EVENT_EXIT, code)

    def _spawn_emit(self, event: str, *args: Any) -> None:
        # emit() is a coroutine but sessions report through sync callbacks; tasks
        # created here run in scheduling order, so events reach the frontend in order.
        task = asyncio.create_task(decky.emit(event, *args))
        self._emits.add(task)
        task.add_done_callback(self._emits.discard)

    async def _end_session(self) -> bool:
        """Discard the session, if any. Call with the lock held."""
        session, self._session = self._session, None
        return session is None or await session.close()

    # ---------------------------------------------------------------- lifecycle

    async def _unload(self) -> None:
        async with self._lock:
            await self._end_session()
        decky.logger.info("CachyOS Update plugin unloaded")

    async def _uninstall(self) -> None:
        decky.logger.info("CachyOS Update plugin uninstalled")

    async def _migration(self) -> None:
        pass
