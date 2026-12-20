import { addEventListener, callable, removeEventListener } from "@decky/api";
import type { Prompt, SessionState } from "../types";

/** Must match the event names in main.py. */
const EVENT_START = "cachy_update/start";
const EVENT_OUTPUT = "cachy_update/output";
const EVENT_PROMPT = "cachy_update/prompt";
const EVENT_EXIT = "cachy_update/exit";

export const startSession = callable<[], { started: boolean }>("start_session");
export const getState = callable<[], SessionState>("get_state");
export const sendInput = callable<[string], { ok: boolean }>("send_input");
export const killSession = callable<[], { ok: boolean }>("kill_session");
export const logError = callable<[string], void>("log_error");

/** Subscribes and returns the matching unsubscribe, for direct use in useEffect. */
const subscribe = <Args extends unknown[]>(
  event: string,
  listener: (...args: Args) => void,
): (() => void) => {
  addEventListener<Args>(event, listener);
  return () => removeEventListener<Args>(event, listener);
};

export const onStart = (listener: () => void) => subscribe<[]>(EVENT_START, listener);

/**
 * `lines` replaces everything from line `start` on, and lines before `first` have
 * been dropped. Lines are numbered from the start of the run.
 */
export const onOutput = (listener: (first: number, start: number, lines: string[]) => void) =>
  subscribe<[number, number, string[]]>(EVENT_OUTPUT, listener);

export const onPrompt = (listener: (prompt: Prompt) => void) =>
  subscribe<[Prompt]>(EVENT_PROMPT, listener);

export const onExit = (listener: (code: number) => void) =>
  subscribe<[number]>(EVENT_EXIT, listener);
