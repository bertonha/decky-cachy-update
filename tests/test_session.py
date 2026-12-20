import asyncio
import os
import signal
import termios
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from unittest import mock

import pytest

import decky
import main
from cachy_update import inhibitor as inhibitor_module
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
    monkeypatch.setattr(inhibitor_module, "INHIBIT_COMMAND", ("cat",))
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


async def wait_until(condition: Callable[[], bool]) -> None:
    async with asyncio.timeout(5):
        while not condition():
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


async def test_start_shows_at_once(plugin: main.Plugin, emit: mock.AsyncMock) -> None:
    # The page opens while the run is still starting, possibly over an old result.
    old = await start(plugin, "echo old; exit 1")
    await wait_until(lambda: mock.call(main.EVENT_EXIT, 1) in emit.await_args_list)
    await wait_until(lambda: not old.reading)
    await asyncio.sleep(0)  # for the last output to be sent
    emit.reset_mock()
    starting = asyncio.create_task(start(plugin, OBEDIENT))
    await asyncio.sleep(0)
    state = await plugin.get_state()
    assert (state["running"], state["lines"], state["exit_code"]) == (True, [], None)
    await wait_for_output(await starting, "ready")
    await wait_until(lambda: emit.await_count >= 2)
    events = [call.args[0] for call in emit.await_args_list]
    assert events[:2] == [main.EVENT_START, main.EVENT_OUTPUT]


async def test_failure_to_start_is_reported(plugin: main.Plugin, emit: mock.AsyncMock) -> None:
    with mock.patch.object(Session, "spawn", side_effect=OSError), pytest.raises(OSError):
        await plugin.start_session()
    await asyncio.sleep(0)
    emit.assert_any_await(main.EVENT_EXIT, main.EXIT_NOT_STARTED)
    assert (await plugin.get_state())["running"] is False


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


@pytest.mark.parametrize(
    "prompt",
    [
        # Older versions of sudo only turn echo off, like `read -s` does.
        "read -rsp Password: p",
        # Newer ones also read key by key.
        "stty -echo -icanon -iexten isig; printf Password:; p=$(head -n 1); stty sane",
    ],
)
async def test_password_prompts_are_flagged(
    plugin: main.Plugin, emit: mock.AsyncMock, prompt: str
) -> None:
    session = await start(plugin, f"{prompt}; echo; read -rp Name: n; echo $p $n")
    await wait_until(lambda: session.prompt == "password")
    assert (await plugin.get_state())["prompt"] == "password"
    assert await plugin.send_input("hunter2\n") == {"ok": True}
    await wait_until(lambda: session.prompt is None)
    await plugin.send_input("me\n")
    await wait_for_output(session, "hunter2 me")
    prompts = [c.args[1] for c in emit.await_args_list if c.args[0] == main.EVENT_PROMPT]
    assert prompts == ["password", None]


async def test_waiting_for_a_key_is_not_a_password_prompt(plugin: main.Plugin) -> None:
    # How cachy-update waits before quitting.
    session = await start_ready(plugin, "read -n 1 -r -s -p ready")
    await wait_until(lambda: session.prompt is not None)
    assert (await plugin.get_state())["prompt"] == "key"


async def test_running_command_under_sudo_is_not_a_prompt(plugin: main.Plugin) -> None:
    # How sudo leaves the terminal while the command it started is running.
    session = await start_ready(plugin, f"stty raw -echo; echo ready; {LOOP}")
    assert not termios.tcgetattr(session.master_fd)[3] & termios.ECHO
    await asyncio.sleep(session_module.PROMPT_POLL_SECONDS * 2)
    assert session.prompt is None


@pytest.mark.parametrize("stopped", [False, True])
async def test_sleep_is_blocked_only_during_a_run(
    plugin: main.Plugin, monkeypatch: pytest.MonkeyPatch, tmp_path: Path, stopped: bool
) -> None:
    log = tmp_path / "log"
    command = ("sh", "-c", f"echo held > '{log}'; cat; echo released >> '{log}'")
    monkeypatch.setattr(inhibitor_module, "INHIBIT_COMMAND", command)
    await start_ready(plugin, "echo ready; read -r")
    await wait_until(lambda: log.exists() and log.read_text() == "held\n")
    await (plugin.kill_session() if stopped else plugin.send_input("\n"))
    await wait_until(lambda: log.read_text() == "held\nreleased\n")


@pytest.mark.parametrize("command", [("/nonexistent",), ("sh", "-c", "echo denied >&2; exit 1")])
async def test_failing_to_block_sleep_is_harmless(
    plugin: main.Plugin,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    command: tuple[str, ...],
) -> None:
    monkeypatch.setattr(inhibitor_module, "INHIBIT_COMMAND", command)
    session = await start_ready(plugin, OBEDIENT)
    await wait_until(lambda: "block" in caplog.text)
    assert session.running
    assert await plugin.kill_session() == {"ok": True}
