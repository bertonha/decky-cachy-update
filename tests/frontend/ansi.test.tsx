import { expect, test } from "vitest";
import { parseAnsi } from "../../src/utils/ansi";

test.each([
  ["plain", [{ text: "plain", style: {} }]],
  ["", []],
  [
    "\x1b[1;33mC\x1b[m o",
    [
      { text: "C", style: { fontWeight: "bold", color: "#eab308" } },
      { text: " o", style: {} },
    ],
  ],
  ["\x1b[92;41mx\x1b[m", [{ text: "x", style: { color: "#4ade80", backgroundColor: "#ef4444" } }]],
  [
    "\x1b[38;5;208;48;2;1;2;3mx\x1b[m",
    [{ text: "x", style: { color: "rgb(255,135,0)", backgroundColor: "rgb(1,2,3)" } }],
  ],
  ["\x1b[7mx\x1b[m", [{ text: "x", style: { color: "#1a1a1a", backgroundColor: "#e5e5e5" } }]],
])("styles %j", (line, segments) => {
  expect(parseAnsi(line)).toEqual(segments);
});
