"""A terminal model that turns program output into lines of text."""

import re
from itertools import groupby

# A full system upgrade prints a lot; keep only the tail the user could scroll to.
MAX_LINES = 3000
# Nothing sane prints lines this long, but one must not grow without bound.
MAX_LINE_CHARS = 2000

# One unit of terminal output: a control sequence, a control character or a run of
# plain text. Sequences are CSI ("\x1b[...m"), strings such as OSC window titles,
# charset selections ("\x1b(B") and two-character escapes.
TOKEN = re.compile(
    r"\x1B\[(?P<params>[0-?]*)[ -/]*(?P<final>[@-~])"
    r"|\x1B[\]PX^_][^\x07\x1B]*(?:\x07|\x1B\\)"
    r"|\x1B[ -/]+[0-~]"
    r"|\x1B[0-~]"
    r"|(?P<control>[\x00-\x1F\x7F])"
    r"|(?P<text>[^\x00-\x1F\x7F]+)"
)

# SGR codes that switch attributes off, and the attributes they apply to.
SGR_OFF = {22: ("1", "2"), 23: ("3",), 24: ("4",), 27: ("7",), 39: ("fg",), 49: ("bg",)}


class Screen:
    """The part of a terminal that line-oriented programs rely on.

    pacman redraws its progress bars by returning to the start of a line, and with
    parallel downloads by moving up and down between several of them. Tracking the
    cursor turns that into lines that change in place rather than a flood of text.
    """

    def __init__(self) -> None:
        # Each line is a list of (style, character) cells.
        self.lines: list[list[tuple[str, str]]] = [[]]
        # How many lines have been dropped from the top, so that a line keeps the
        # same number for as long as it exists.
        self.first = 0
        self._row = 0
        self._col = 0
        self._attributes: dict[str, str] = {}
        self._style = ""
        # Starts out dirty, as the frontend has yet to hear of even the first line.
        self._dirty: int | None = 0

    def feed(self, text: str) -> None:
        for token in TOKEN.finditer(text):
            if run := token["text"]:
                self._write(run)
            elif control := token["control"]:
                self._control(control)
            elif final := token["final"]:
                self._csi(final, token["params"])
        if (excess := len(self.lines) - MAX_LINES) > 0:
            del self.lines[:excess]
            self.first += excess
            self._row = max(self._row - excess, 0)
            if self._dirty is not None:
                self._dirty = max(self._dirty - excess, 0)

    def render(self, start: int = 0) -> list[str]:
        """Lines from `start` on, each carrying its own SGR codes."""
        rendered = []
        for line in self.lines[start:]:
            parts = []
            for style, cells in groupby(line, key=lambda cell: cell[0]):
                text = "".join(char for _, char in cells)
                parts.append(f"\x1b[{style}m{text}\x1b[m" if style else text)
            rendered.append("".join(parts))
        return rendered

    def take_update(self) -> tuple[int, int, list[str]] | None:
        """What changed since the last call: (first line kept, first line changed,
        every line from there on), with lines numbered from the start of the run."""
        if self._dirty is None:
            return None
        start, self._dirty = self._dirty, None
        return self.first, self.first + start, self.render(start)

    def _touch(self) -> None:
        self._dirty = self._row if self._dirty is None else min(self._dirty, self._row)

    def _write(self, text: str) -> None:
        while text:
            if self._col >= MAX_LINE_CHARS:
                self._move_to(self._row + 1)
            run, text = text[: MAX_LINE_CHARS - self._col], text[MAX_LINE_CHARS - self._col :]
            line = self.lines[self._row]
            line.extend([("", " ")] * (self._col - len(line)))
            line[self._col : self._col + len(run)] = [(self._style, char) for char in run]
            self._col += len(run)
            self._touch()

    def _move_to(self, row: int) -> None:
        """Go to the start of `row`, adding lines if it's past the end."""
        self._row = max(row, 0)
        self._col = 0
        while self._row >= len(self.lines):
            self.lines.append([])
            self._dirty = min(
                len(self.lines) - 1, self._row if self._dirty is None else self._dirty
            )

    def _control(self, char: str) -> None:
        if char == "\n":
            self._move_to(self._row + 1)
        elif char == "\r":
            self._col = 0
        elif char == "\b":
            self._col = max(self._col - 1, 0)
        elif char == "\t":
            self._col = min((self._col // 8 + 1) * 8, MAX_LINE_CHARS)

    def _csi(self, final: str, params: str) -> None:
        if final == "m":
            self._sgr(params)
            return
        if params and not params.isdecimal():
            return
        amount = int(params or 0)
        # Moves stay within the output so far; only a newline adds to it.
        distance = max(amount, 1)
        last = len(self.lines) - 1
        if final in "AF":
            self._row = max(self._row - distance, 0)
        elif final in "BE":
            self._row = min(self._row + distance, last)
        elif final == "C":
            self._col = min(self._col + distance, MAX_LINE_CHARS)
        elif final == "D":
            self._col = max(self._col - distance, 0)
        elif final == "G":
            self._col = min(distance - 1, MAX_LINE_CHARS)
        elif final == "K":
            self._erase_in_line(amount)
        elif final == "J" and amount == 0:
            self._erase_in_line(0)
            del self.lines[self._row + 1 :]
        if final in "EF":
            self._col = 0

    def _erase_in_line(self, mode: int) -> None:
        line = self.lines[self._row]
        if mode == 0:
            del line[self._col :]
        elif mode == 1:
            erased = min(self._col + 1, len(line))
            line[:erased] = [("", " ")] * erased
        elif mode == 2:
            line.clear()
        self._touch()

    def _sgr(self, params: str) -> None:
        codes = params.split(";")
        while codes:
            code = int(codes[0]) if codes[0].isdecimal() else 0
            # 256-color and RGB codes bring their arguments along.
            size = {"5": 3, "2": 5}.get(codes[1], 1) if code in (38, 48) and codes[1:] else 1
            value, codes = ";".join(codes[:size]), codes[size:]
            if code == 0:
                self._attributes.clear()
            elif code in SGR_OFF:
                for name in SGR_OFF[code]:
                    self._attributes.pop(name, None)
            elif 30 <= code <= 38 or 90 <= code <= 97:
                self._attributes["fg"] = value
            elif 40 <= code <= 48 or 100 <= code <= 107:
                self._attributes["bg"] = value
            elif code in (1, 2, 3, 4, 7):
                self._attributes[str(code)] = value
        self._style = ";".join(self._attributes.values())
