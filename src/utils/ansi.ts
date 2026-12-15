import type { CSSProperties } from "react";

/** A run of text sharing one style. */
export interface AnsiSegment {
  text: string;
  style: CSSProperties;
}

// Standard 16-color palette, tuned to stay readable on the dark output box.
const PALETTE = [
  "#3b3b3b", // black
  "#ef4444", // red
  "#22c55e", // green
  "#eab308", // yellow
  "#3b82f6", // blue
  "#d946ef", // magenta
  "#06b6d4", // cyan
  "#e5e5e5", // white
  "#737373", // bright black
  "#f87171", // bright red
  "#4ade80", // bright green
  "#facc15", // bright yellow
  "#60a5fa", // bright blue
  "#e879f9", // bright magenta
  "#22d3ee", // bright cyan
  "#ffffff", // bright white
];

/** xterm 256-color index → CSS color. */
const color256 = (n: number): string | undefined => {
  if (n < 0 || n > 255) return undefined;
  if (n < 16) return PALETTE[n];
  if (n < 232) {
    const i = n - 16;
    const level = (v: number) => (v === 0 ? 0 : 55 + v * 40);
    return `rgb(${level(Math.floor(i / 36))},${level(Math.floor(i / 6) % 6)},${level(i % 6)})`;
  }
  const gray = 8 + (n - 232) * 10;
  return `rgb(${gray},${gray},${gray})`;
};

interface State {
  fg?: string;
  bg?: string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
  inverse?: boolean;
}

const toStyle = (s: State): CSSProperties => {
  const fg = s.inverse ? (s.bg ?? "#1a1a1a") : s.fg;
  const bg = s.inverse ? (s.fg ?? "#e5e5e5") : s.bg;
  const style: CSSProperties = {};
  if (fg) style.color = fg;
  if (bg) style.backgroundColor = bg;
  if (s.bold) style.fontWeight = "bold";
  if (s.dim) style.opacity = 0.7;
  if (s.italic) style.fontStyle = "italic";
  if (s.underline) style.textDecoration = "underline";
  return style;
};

/** Parses an extended color (`38;5;n` or `38;2;r;g;b`); returns the color and codes consumed. */
const extendedColor = (codes: number[], i: number): [string | undefined, number] => {
  if (codes[i + 1] === 5) return [color256(codes[i + 2] ?? -1), 2];
  if (codes[i + 1] === 2) {
    const [r, g, b] = [codes[i + 2], codes[i + 3], codes[i + 4]];
    return [
      r === undefined || g === undefined || b === undefined ? undefined : `rgb(${r},${g},${b})`,
      4,
    ];
  }
  return [undefined, 0];
};

const applySgr = (state: State, params: string): State => {
  const codes = params === "" ? [0] : params.split(";").map((p) => (p === "" ? 0 : Number(p)));
  let s = { ...state };
  for (let i = 0; i < codes.length; i++) {
    const c = codes[i];
    if (c === undefined) continue;
    if (c === 0) s = {};
    else if (c === 1) s.bold = true;
    else if (c === 2) s.dim = true;
    else if (c === 3) s.italic = true;
    else if (c === 4) s.underline = true;
    else if (c === 7) s.inverse = true;
    else if (c === 22) s.bold = s.dim = false;
    else if (c === 23) s.italic = false;
    else if (c === 24) s.underline = false;
    else if (c === 27) s.inverse = false;
    else if (c >= 30 && c <= 37) s.fg = PALETTE[c - 30];
    else if (c >= 90 && c <= 97) s.fg = PALETTE[c - 90 + 8];
    else if (c === 39) s.fg = undefined;
    else if (c >= 40 && c <= 47) s.bg = PALETTE[c - 40];
    else if (c >= 100 && c <= 107) s.bg = PALETTE[c - 100 + 8];
    else if (c === 49) s.bg = undefined;
    else if (c === 38 || c === 48) {
      const [color, used] = extendedColor(codes, i);
      if (c === 38) s.fg = color;
      else s.bg = color;
      i += used;
    }
  }
  return s;
};

// SGR sequences, plus any other escape the backend let through, which is dropped.
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching ESC is the point of an ANSI parser
const ESCAPE = /\x1b\[([0-9;]*)m|\x1b(?:\[[0-?]*[ -/]*[@-~]|[@-~]|[0-9])?/g;

/** Splits terminal output into styled segments, dropping non-color escapes. */
export const parseAnsi = (input: string): AnsiSegment[] => {
  const segments: AnsiSegment[] = [];
  let state: State = {};
  let last = 0;
  const push = (text: string) => {
    if (!text) return;
    const style = toStyle(state);
    const prev = segments[segments.length - 1];
    // Merge with the previous run when nothing visible changed between them.
    if (prev && JSON.stringify(prev.style) === JSON.stringify(style)) prev.text += text;
    else segments.push({ text, style });
  };
  for (const match of input.matchAll(ESCAPE)) {
    push(input.slice(last, match.index));
    last = match.index + match[0].length;
    if (match[1] !== undefined) state = applySgr(state, match[1]);
  }
  push(input.slice(last));
  return segments;
};
