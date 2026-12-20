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
