import asyncio
import os
import signal
from collections.abc import AsyncIterator
from unittest import mock

import pytest

import decky
import main
from cachy_update import session as session_module
from cachy_update.session import Session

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


@pytest.fixture
def emit(monkeypatch: pytest.MonkeyPatch) -> mock.AsyncMock:
    emit = mock.AsyncMock()
    monkeypatch.setattr(decky, "emit", emit)
    return emit


@pytest.fixture
async def plugin(
    monkeypatch: pytest.MonkeyPatch, emit: mock.AsyncMock
) -> AsyncIterator[main.Plugin]:
    monkeypatch.setattr(session_module, "INTERRUPT_GRACE_SECONDS", 1.0)
    monkeypatch.setattr(session_module, "KILL_GRACE_SECONDS", 0.5)
    plugin = main.Plugin()
    await plugin._main()
    yield plugin
    await plugin._unload()


async def start(plugin: main.Plugin, command: str) -> Session:
    with mock.patch.object(main, "UPDATE_COMMAND", command):
        assert await plugin.start_session() == {"started": True}
    assert plugin._session is not None
    return plugin._session


async def wait_for_output(session: Session, text: str) -> None:
    async with asyncio.timeout(5):
        while text not in "\n".join(session.screen.render()):
            await asyncio.sleep(0.01)


async def start_ready(plugin: main.Plugin, command: str) -> Session:
    session = await start(plugin, command)
    await wait_for_output(session, "ready")
    return session


async def test_exit_is_reported_with_its_code(plugin: main.Plugin, emit: mock.AsyncMock) -> None:
    session = await start(plugin, "echo hello; exit 7")
    await wait_for_output(session, "hello")
    assert session.monitor is not None
    async with asyncio.timeout(5):
        await session.monitor
    await asyncio.sleep(0)
    emit.assert_any_await(main.EVENT_EXIT, 7)
    state = await plugin.get_state()
    assert (state["running"], state["exit_code"]) == (False, 7)


async def test_start_refuses_while_running(plugin: main.Plugin) -> None:
    session = await start_ready(plugin, OBEDIENT)
    assert await plugin.start_session() == {"started": False}
    assert plugin._session is session
    assert session.running


async def test_concurrent_starts_run_once(plugin: main.Plugin) -> None:
    with mock.patch.object(main, "UPDATE_COMMAND", OBEDIENT):
        results = await asyncio.gather(plugin.start_session(), plugin.start_session())
    assert [r["started"] for r in results] == [True, False]


async def test_start_waits_for_a_stopping_run(plugin: main.Plugin) -> None:
    old = await start_ready(plugin, IGNORES_INT)
    kill = asyncio.create_task(plugin.kill_session())
    await asyncio.sleep(0.1)
    assert group_alive(old.proc.pid)
    new = await start(plugin, OBEDIENT)
    assert not group_alive(old.proc.pid)
    assert new.running
    assert await kill == {"ok": True}


async def test_stop_interrupts_before_signalling(plugin: main.Plugin) -> None:
    session = await start_ready(plugin, OBEDIENT)
    with mock.patch.object(session, "signal_group") as signal_group:
        assert await plugin.kill_session() == {"ok": True}
    signal_group.assert_not_called()
    assert not group_alive(session.proc.pid)


async def test_stop_keeps_draining_output(
    plugin: main.Plugin, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(session_module, "INTERRUPT_GRACE_SECONDS", 5.0)
    session = await start_ready(plugin, NOISY_CLEANUP)
    assert await plugin.kill_session() == {"ok": True}
    assert session.proc.returncode == 3


@pytest.mark.parametrize("command", [IGNORES_INT_AND_TERM, LEAVES_CHILD])
async def test_stop_leaves_nothing_behind(plugin: main.Plugin, command: str) -> None:
    session = await start_ready(plugin, command)
    assert await plugin.kill_session() == {"ok": True}
    assert not group_alive(session.proc.pid)


async def test_failure_to_stop_is_reported(plugin: main.Plugin) -> None:
    session = await start_ready(plugin, IGNORES_INT_AND_TERM)
    # Stands in for root's processes, which the plugin may not signal.
    with mock.patch.object(session, "signal_group"):
        assert await plugin.kill_session() == {"ok": False}
    session.signal_group(signal.SIGKILL)
    assert await session.wait_gone(2.0)


async def test_killed_run_reports_no_exit(plugin: main.Plugin, emit: mock.AsyncMock) -> None:
    await start_ready(plugin, OBEDIENT)
    await plugin.kill_session()
    assert main.EVENT_EXIT not in [call.args[0] for call in emit.await_args_list]


async def test_frequent_output_is_batched(plugin: main.Plugin, emit: mock.AsyncMock) -> None:
    session = await start(plugin, 'for i in {1..200}; do printf "$i%%\\r"; done; echo; echo end')
    await wait_for_output(session, "end")
    async with asyncio.timeout(5):
        while session.reading:
            await asyncio.sleep(0.01)
    await asyncio.sleep(0)
    updates = [c.args[1:] for c in emit.await_args_list if c.args[0] == main.EVENT_OUTPUT]
    assert 1 <= len(updates) < 20
    shown: list[str] = []
    for _, start_line, changed in updates:
        shown[start_line:] = changed
    assert shown == session.screen.render() == ["200%", "end", ""]
