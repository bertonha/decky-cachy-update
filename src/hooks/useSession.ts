import { toaster } from "@decky/api";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  getState,
  killSession,
  onExit,
  onOutput,
  onPrompt,
  onStart,
  sendInput,
  startSession,
} from "../api";
import type { Prompt, Status, Transcript } from "../types";
import { safeAsync } from "../utils";
import { UPDATE_COMMAND } from "../utils/constants";
import { applyUpdate, EMPTY_TRANSCRIPT } from "../utils/transcript";

export interface Session {
  status: Status;
  transcript: Transcript;
  prompt: Prompt;
  start: () => Promise<void>;
  send: (text: string) => Promise<void>;
  kill: () => Promise<void>;
  reset: () => Promise<void>;
}

/**
 * Mirrors the backend session. Output arrives as pushed events rather than by
 * polling; `sync` pulls the authoritative transcript on mount and once a run
 * fails, which also covers anything emitted while the page was being remounted.
 */
export interface SessionOptions {
  /** Called after a run exits with code 0 and the session has been reset. */
  onSuccess?: () => void;
}

export const useSession = ({ onSuccess }: SessionOptions = {}): Session => {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [transcript, setTranscriptState] = useState(EMPTY_TRANSCRIPT);
  const [prompt, setPrompt] = useState<Prompt>(null);
  // Mirrored in a ref so output events can tell whether they fit what's there.
  const transcriptRef = useRef(EMPTY_TRANSCRIPT);
  const setTranscript = useCallback((next: Transcript) => {
    transcriptRef.current = next;
    setTranscriptState(next);
  }, []);
  // Kept in a ref so a new callback identity doesn't resubscribe the events.
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  const sync = useCallback(async (): Promise<Status | undefined> => {
    const state = await safeAsync(getState, "useSession -> sync");
    if (!state) return undefined;
    let next: Status;
    if (state.running) next = { kind: "running" };
    else if (state.exit_code !== null) next = { kind: "exited", code: state.exit_code };
    else next = { kind: "idle" };
    setTranscript({ first: state.first, lines: state.lines });
    setPrompt(state.prompt);
    setStatus(next);
    return next;
  }, [setTranscript]);

  // Discards the finished session on the backend as well, so the transcript and
  // exit code can't be restored by the next sync(); the panel comes back on a
  // clean Run button instead of the previous run's result.
  const reset = useCallback(async () => {
    setTranscript(EMPTY_TRANSCRIPT);
    setStatus({ kind: "idle" });
    await safeAsync(killSession, "useSession -> reset");
  }, [setTranscript]);

  const showStarting = useCallback(() => {
    setTranscript(EMPTY_TRANSCRIPT);
    setPrompt(null);
    setStatus({ kind: "running" });
  }, [setTranscript]);

  const start = useCallback(async () => {
    showStarting();
    const result = await safeAsync(startSession, "useSession -> start");
    if (result?.started) return;
    // The backend refuses to start over a run in progress; show that one instead.
    const current = await sync();
    if (current?.kind !== "running") {
      setStatus({ kind: "error", message: `Could not start ${UPDATE_COMMAND}.` });
    }
  }, [sync, showStarting]);

  useEffect(() => {
    // Runs can be started from elsewhere too, namely the quick-access menu.
    const offStart = onStart(showStarting);
    const offOutput = onOutput((first, start, lines) => {
      const next = applyUpdate(transcriptRef.current, first, start, lines);
      if (next) setTranscript(next);
      else void sync();
    });
    const offPrompt = onPrompt(setPrompt);
    const offExit = onExit((code) => {
      // A successful update has nothing left to report, so the session is
      // discarded and the owner is told (the page closes itself). A failure
      // keeps its transcript on screen — that output is the only clue to what broke.
      if (code === 0) {
        void reset();
        onSuccessRef.current?.();
        return;
      }
      setStatus({ kind: "exited", code });
      // Trailing updates may still be in flight; the backend transcript wins.
      void sync();
    });
    void sync();
    return () => {
      offStart();
      offOutput();
      offPrompt();
      offExit();
    };
  }, [sync, reset, showStarting, setTranscript]);

  const send = useCallback(async (text: string) => {
    await safeAsync(() => sendInput(`${text}\n`), "useSession -> send");
  }, []);

  const kill = useCallback(async () => {
    const result = await safeAsync(killSession, "useSession -> kill");
    setStatus({ kind: "killed" });
    // A toast, since the page has usually been closed by the time this is known.
    if (!result?.ok) {
      toaster.toast({
        title: "CachyOS Update",
        body: "The update could not be stopped and may still be running.",
      });
    }
  }, []);

  return { status, transcript, prompt, start, send, kill, reset };
};
