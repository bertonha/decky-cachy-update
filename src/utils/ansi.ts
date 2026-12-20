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

/** Turns a style as the backend writes it, e.g. `1;33` or `38;5;208`, into CSS. */
const toStyle = (sgr: string): CSSProperties => {
  const style: CSSProperties = {};
  let fg: string | undefined;
  let bg: string | undefined;
  let inverse = false;
  const codes = sgr.split(";").map(Number);
  while (codes.length > 0) {
    const code = codes.shift() ?? 0;
    if (code === 1) style.fontWeight = "bold";
    else if (code === 2) style.opacity = 0.7;
    else if (code === 3) style.fontStyle = "italic";
    else if (code === 4) style.textDecoration = "underline";
    else if (code === 7) inverse = true;
    else if (code === 38 || code === 48) {
      // Followed by `5;index` or `2;red;green;blue`.
      const color =
        codes.shift() === 5 ? color256(codes.shift() ?? -1) : `rgb(${codes.splice(0, 3).join()})`;
      if (code === 38) fg = color;
      else bg = color;
    } else if (code >= 100) bg = PALETTE[code - 100 + 8];
    else if (code >= 90) fg = PALETTE[code - 90 + 8];
    else if (code >= 40) bg = PALETTE[code - 40];
    else if (code >= 30) fg = PALETTE[code - 30];
  }
  if (inverse) [fg, bg] = [bg ?? "#1a1a1a", fg ?? "#e5e5e5"];
  if (fg) style.color = fg;
  if (bg) style.backgroundColor = bg;
  return style;
};

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching ESC is the point of an ANSI parser
const STYLED_RUN = /(?:\x1b\[([\d;]+)m)?([^\x1b]+)(?:\x1b\[m)?/g;

/**
 * Splits a line from the backend into styled segments. The backend has already worked
 * out the styles, so each styled run is simply wrapped in its codes and a reset.
 */
export const parseAnsi = (line: string): AnsiSegment[] =>
  Array.from(line.matchAll(STYLED_RUN), ([, sgr, text = ""]) => ({
    text,
    style: sgr ? toStyle(sgr) : {},
  }));
