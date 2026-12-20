import asyncio
import logging
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

# Decky Loader injects `decky` at runtime; stand in for the parts main.py uses.
decky = types.ModuleType("decky")
decky.logger = logging.getLogger("decky-test")
decky.logger.addHandler(logging.NullHandler())
decky.logger.propagate = False
decky.DECKY_PLUGIN_RUNTIME_DIR = tempfile.gettempdir()
decky.emit = mock.AsyncMock()
sys.modules["decky"] = decky
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import main  # noqa: E402

LOOP = "while :; do sleep 0.05; done"
OBEDIENT = f"echo ready; {LOOP}"
IGNORES_INT = f"trap '' INT; echo ready; {LOOP}"
IGNORES_INT_AND_TERM = f"trap '' INT TERM; echo ready; {LOOP}"
# Cleans up on Ctrl-C, printing more than a pty buffers: it can only finish if
# the backend keeps reading while it waits.
NOISY_CLEANUP = (
    "trap 'head -c 300000 /dev/zero | tr \"\\0\" x; echo; echo cleaned; exit 3' INT; "
    f"echo ready; {LOOP}"
)
# The shell dies on Ctrl-C but leaves a process behind that only SIGKILL stops.
LEAVES_CHILD = f"(trap '' INT TERM HUP; echo ready; {LOOP}) & wait"


def group_alive(pgid: int) -> bool:
    try:
        os.killpg(pgid, 0)
    except ProcessLookupError:
        return False
    return True


class SessionTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        for name, value in (("INTERRUPT_GRACE_SECONDS", 1.0), ("KILL_GRACE_SECONDS", 0.5)):
            patcher = mock.patch.object(main, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        decky.emit.reset_mock()
        self.plugin = main.Plugin()
        await self.plugin._main()
        self.addAsyncCleanup(self.plugin._unload)

    async def start(self, command: str) -> main.Session:
        with mock.patch.object(main, "UPDATE_COMMAND", command):
            self.assertEqual(await self.plugin.start_session(), {"started": True})
        session = self.plugin._session
        assert session is not None
        return session

    async def start_ready(self, command: str) -> main.Session:
        session = await self.start(command)
        async with asyncio.timeout(5):
            while "ready" not in session.transcript():
                await asyncio.sleep(0.01)
        return session

    async def test_exit_is_reported_with_its_code(self) -> None:
        session = await self.start("echo hello; exit 7")
        async with asyncio.timeout(5):
            await session.monitor
            while "hello" not in session.transcript():
                await asyncio.sleep(0.01)
        decky.emit.assert_any_await(main.EVENT_EXIT, 7)
        state = await self.plugin.get_state()
        self.assertEqual((state["running"], state["exit_code"]), (False, 7))

    async def test_start_refuses_while_running(self) -> None:
        session = await self.start_ready(OBEDIENT)
        self.assertEqual(await self.plugin.start_session(), {"started": False})
        self.assertIs(self.plugin._session, session)
        self.assertTrue(session.running)

    async def test_concurrent_starts_run_once(self) -> None:
        with mock.patch.object(main, "UPDATE_COMMAND", OBEDIENT):
            results = await asyncio.gather(self.plugin.start_session(), self.plugin.start_session())
        self.assertEqual([r["started"] for r in results], [True, False])

    async def test_start_waits_for_a_stopping_run(self) -> None:
        old = await self.start_ready(IGNORES_INT)
        kill = asyncio.create_task(self.plugin.kill_session())
        await asyncio.sleep(0.1)
        self.assertTrue(group_alive(old.proc.pid))
        new = await self.start(OBEDIENT)
        self.assertFalse(group_alive(old.proc.pid))
        self.assertTrue(new.running)
        self.assertEqual(await kill, {"ok": True})

    async def test_stop_interrupts_before_signalling(self) -> None:
        session = await self.start_ready(OBEDIENT)
        with mock.patch.object(self.plugin, "_signal_group") as signal_group:
            self.assertEqual(await self.plugin.kill_session(), {"ok": True})
        signal_group.assert_not_called()
        self.assertFalse(group_alive(session.proc.pid))

    async def test_stop_keeps_draining_output(self) -> None:
        session = await self.start_ready(NOISY_CLEANUP)
        with mock.patch.object(main, "INTERRUPT_GRACE_SECONDS", 5.0):
            self.assertEqual(await self.plugin.kill_session(), {"ok": True})
        self.assertEqual(session.proc.returncode, 3)

    async def test_stop_escalates_to_sigkill(self) -> None:
        session = await self.start_ready(IGNORES_INT_AND_TERM)
        self.assertEqual(await self.plugin.kill_session(), {"ok": True})
        self.assertFalse(group_alive(session.proc.pid))

    async def test_stop_covers_processes_outliving_the_shell(self) -> None:
        session = await self.start_ready(LEAVES_CHILD)
        self.assertEqual(await self.plugin.kill_session(), {"ok": True})
        self.assertFalse(group_alive(session.proc.pid))

    async def test_failure_to_stop_is_reported(self) -> None:
        session = await self.start_ready(IGNORES_INT_AND_TERM)
        # Stands in for root's processes, which the plugin may not signal.
        with mock.patch.object(self.plugin, "_signal_group"):
            self.assertEqual(await self.plugin.kill_session(), {"ok": False})
        main.Plugin._signal_group(session, main.signal.SIGKILL)
        self.assertTrue(await self.plugin._wait_gone(session, 2.0))

    async def test_killed_run_reports_no_exit(self) -> None:
        await self.start_ready(OBEDIENT)
        await self.plugin.kill_session()
        self.assertNotIn(main.EVENT_EXIT, [c.args[0] for c in decky.emit.await_args_list])


if __name__ == "__main__":
    unittest.main()
