import type { Transcript } from "../types";

export const EMPTY_TRANSCRIPT: Transcript = { first: 0, lines: [] };

/**
 * Applies an output event, or returns `undefined` if it doesn't connect to what is
 * already there and the whole transcript has to be fetched instead.
 */
export const applyUpdate = (
  { first: oldFirst, lines: oldLines }: Transcript,
  first: number,
  start: number,
  lines: string[],
): Transcript | undefined => {
  if (first < oldFirst || start > oldFirst + oldLines.length) return undefined;
  return { first, lines: [...oldLines.slice(first - oldFirst, start - oldFirst), ...lines] };
};

// Strips SGR codes, which cachy-update puts between "==>" and the label.
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching escape codes is the point
const SGR = /\x1b\[[0-9;]*m/g;
const PROBLEM = /==> (ERROR|WARNING):/;

/**
 * Whether cachy-update said that something went wrong. It still exits with 0 after,
 * say, an AUR or Flatpak update fails, or leaving a pending kernel update unapplied.
 */
export const reportsProblem = (lines: string[]): boolean =>
  lines.some((line) => PROBLEM.test(line.replace(SGR, "")));
