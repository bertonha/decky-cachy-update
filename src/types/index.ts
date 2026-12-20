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
 * What the panel is currently showing. Modelled as a union so "finished with a
 * code" and "killed by the user" can't be confused for one another.
 */
export type Status =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "exited"; code: number }
  | { kind: "killed" }
  | { kind: "error"; message: string };
