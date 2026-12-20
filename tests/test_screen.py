from unittest import mock

import pytest

from cachy_update import screen as screen_module
from cachy_update.screen import Screen
from cachy_update.session import Session


def lines(*chunks: str) -> list[str]:
    """The lines on screen after a session reads `chunks` one at a time."""
    session = Session(mock.Mock(), -1, mock.Mock(), mock.Mock(), mock.Mock())
    for chunk in chunks:
        session.feed(chunk.encode())
    return session.screen.render()


@pytest.mark.parametrize(
    ("output", "expected"),
    [
        ("a\r\nb", ["a", "b"]),
        ("a\r\r\nb", ["a", "b"]),
        ("a\r\n\r\nb", ["a", "", "b"]),
        ("pkg  10%\rpkg  50%\rpkg 100%\r\ndone", ["pkg 100%", "done"]),
        ("long text\rab", ["abng text"]),
        ("long text\r\x1b[Kab", ["ab"]),
        ("abc\b\bX", ["aXc"]),
        ("a\tb", ["a       b"]),
        ("a\r\nb\r\nc\x1b[2A\r\x1b[J", [""]),
    ],
)
def test_lines_are_redrawn_in_place(output: str, expected: list[str]) -> None:
    assert lines(output) == expected


@pytest.mark.parametrize(
    "sequence",
    [
        "\x1b]0;title\x07",
        "\x1b]8;;http://x\x1b\\",
        "\x1b(B",
        "\x1b[?25l",
        "\x1b[2J",
        "\x1b=",
        "\x07",
    ],
)
def test_other_sequences_leave_no_trace(sequence: str) -> None:
    assert lines(f"a{sequence}b") == ["ab"]
    # However the reads happen to split it.
    assert lines("a", *sequence, "b") == ["ab"]


def test_parallel_downloads_keep_one_line_each() -> None:
    # What pacman prints: a line per download, then moves between them to redraw.
    assert lines(
        " foo\n bar\n",
        "\x1b[2F foo  50%\r",
        "\x1b[1E bar  30%\r",
        "\x1b[1F foo 100%\r",
        "\x1b[1E bar 100%\r",
        "\x1b[1E:: done\n",
    ) == [" foo 100%", " bar 100%", ":: done", ""]


@pytest.mark.parametrize(
    ("output", "expected"),
    [
        ("\x1b[1;33mC\x1b[mo", ["\x1b[1;33mC\x1b[mo"]),
        ("\x1b[0;37mo\x1b[0m", ["\x1b[37mo\x1b[m"]),
        ("\x1b[31ma\nb", ["\x1b[31ma\x1b[m", "\x1b[31mb\x1b[m"]),
        ("\x1b[1;31ma\x1b[22;39mb", ["\x1b[1;31ma\x1b[mb"]),
        (
            "\x1b[38;5;208ma\x1b[48;2;1;2;3mb",
            ["\x1b[38;5;208ma\x1b[m\x1b[38;5;208;48;2;1;2;3mb\x1b[m"],
        ),
    ],
)
def test_styles_are_kept_per_line(output: str, expected: list[str]) -> None:
    assert lines(output) == expected


def test_update_covers_only_what_changed() -> None:
    screen = Screen()
    screen.feed("a\nb\nc")
    assert screen.take_update() == (0, 0, ["a", "b", "c"])
    assert screen.take_update() is None
    screen.feed("\rC")
    assert screen.take_update() == (0, 2, ["C"])
    screen.feed("\x1b[1F")
    assert screen.take_update() is None
    screen.feed("B")
    assert screen.take_update() == (0, 1, ["B", "C"])
    screen.feed("\n\n")
    assert screen.take_update() == (0, 3, [""])


def test_old_lines_are_dropped(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(screen_module, "MAX_LINES", 3)
    screen = Screen()
    screen.feed("a\nb\nc")
    screen.take_update()
    screen.feed("\nd\ne")
    assert screen.take_update() == (2, 3, ["d", "e"])
    assert screen.render() == ["c", "d", "e"]


def test_long_lines_are_broken_up(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(screen_module, "MAX_LINE_CHARS", 4)
    assert lines("abcdefghij") == ["abcd", "efgh", "ij"]


def test_a_leading_blank_line_is_reported() -> None:
    screen = Screen()
    screen.feed("\na")
    assert screen.take_update() == (0, 0, ["", "a"])
