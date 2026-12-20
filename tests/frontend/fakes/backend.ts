import { vi } from "vitest";
import type { Prompt, SessionState } from "../../../src/types";

/** Stands in for main.py, following the same rules about what can start when. */
export const listeners = new Map<string, Set<(...args: never[]) => void>>();

const IDLE: SessionState = {
  first: 0,
  lines: [],
  running: false,
  prompt: null,
  exit_code: null,
};

let state = IDLE;
/** Held up by tests to act like a start that waits for an earlier run to stop. */
let startGate: Promise<void> = Promise.resolve();

// Calls go over a socket, so answers never arrive within the same tick.
const roundTrip = () => new Promise<void>((resolve) => setTimeout(resolve, 1));

export const emit = (event: string, ...args: unknown[]) => {
  for (const listener of listeners.get(`cachy_update/${event}`) ?? []) {
    (listener as (...args: unknown[]) => void)(...args);
  }
};

export const backend = {
  start_session: vi.fn(async () => {
    if (state.running) return { started: false };
    state = { ...IDLE, running: true };
    emit("start");
    await startGate;
    await roundTrip();
    return { started: true };
  }),
  get_state: vi.fn(async () => {
    const answer = state;
    await roundTrip();
    return answer;
  }),
  kill_session: vi.fn(async () => {
    state = IDLE;
    await roundTrip();
    return { ok: true };
  }),
  send_input: vi.fn(async (_text: string) => ({ ok: true })),
  log_error: vi.fn(async (_error: string) => {}),
};

export const setState = (next: Partial<SessionState>) => {
  state = { ...IDLE, ...next };
};

export const holdStart = () => {
  startGate = new Promise(() => {});
};

export const output = (...lines: string[]) => {
  state = { ...state, lines };
  emit("output", 0, 0, lines);
};

/** An event carrying only part of the output; `all` is what the backend then holds. */
export const partialOutput = (all: string[], first: number, start: number) => {
  state = { ...state, first, lines: all };
  emit("output", first, start, all.slice(start - first));
};

export const waitFor = (prompt: Prompt) => {
  state = { ...state, prompt };
  emit("prompt", prompt);
};

export const exit = (code: number) => {
  state = { ...state, running: false, exit_code: code };
  emit("exit", code);
};

export const resetBackend = () => {
  listeners.clear();
  state = IDLE;
  startGate = Promise.resolve();
  vi.clearAllMocks();
};
