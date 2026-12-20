/** Terminal output, as lines that each carry their own SGR codes. */
export interface Transcript {
  /** Number of the first line kept; older ones have been dropped. */
  first: number;
  lines: string[];
}

/**
 * What the run is known to be waiting for, if anything. It only waits for a single
 * key before installing anything or once it's done, so stopping it then is harmless.
 */
export type Prompt = "password" | "key" | null;

/** Shape of the backend's `get_state` response. */
export interface SessionState extends Transcript {
  running: boolean;
  prompt: Prompt;
  exit_code: number | null;
}

/**
 * What the page is currently showing.
 */
export type Status =
  | { kind: "idle" }
  | { kind: "running" }
  /** Succeeded, so the page is closing. */
  | { kind: "done" }
  | { kind: "exited"; code: number }
  | { kind: "error"; message: string };
