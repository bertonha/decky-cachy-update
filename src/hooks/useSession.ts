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
import type { Prompt, SessionState, Status, Transcript } from "../types";
import { safeAsync } from "../utils";
import { UPDATE_COMMAND } from "../utils/constants";
import { applyUpdate, EMPTY_TRANSCRIPT, reportsProblem } from "../utils/transcript";

export interface Session {
  status: Status;
  transcript: Transcript;
  prompt: Prompt;
  start: () => Promise<void>;
  send: (text: string) => Promise<void>;
  kill: () => Promise<void>;
}

interface SessionOptions {
  /** Called after a run exits with code 0, as its session is being discarded. */
  onSuccess?: () => void;
}

/**
 * Mirrors the backend session. Output arrives as pushed events rather than by
 * polling; `sync` pulls the authoritative transcript on mount and once a run
 * fails, which also covers anything emitted while the page was being remounted.
 */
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

  const applyState = useCallback(
    (state: SessionState): Status => {
      let next: Status;
      if (state.running) next = { kind: "running" };
      else if (state.exit_code !== null) next = { kind: "exited", code: state.exit_code };
      else next = { kind: "idle" };
      setTranscript({ first: state.first, lines: state.lines });
      setPrompt(state.prompt);
      setStatus(next);
      return next;
    },
    [setTranscript],
  );

  const sync = useCallback(async (): Promise<Status | undefined> => {
    const state = await safeAsync(getState, "useSession -> sync");
    return state && applyState(state);
  }, [applyState]);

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
      void (async () => {
        // Trailing updates may still be in flight; the backend transcript wins.
        const state = await safeAsync(getState, "useSession -> exit");
        const lines = state?.lines ?? transcriptRef.current.lines;
        // A successful update has nothing left to report, so the session is
        // discarded and the owner is told (the page closes itself). Anything else
        // keeps its transcript on screen, as that output is the only clue to what
        // broke. Exiting with 0 is not enough: cachy-update also does that after
        // only some of the update failed, having said so in the output.
        if (code === 0 && !reportsProblem(lines)) {
          // The transcript stays as it is, for the page not to change while it closes.
          setStatus({ kind: "done" });
          void safeAsync(killSession, "useSession -> discard");
          onSuccessRef.current?.();
          return;
        }
        if (state) applyState(state);
        setStatus({ kind: "exited", code });
      })();
    });
    void sync();
    return () => {
      offStart();
      offOutput();
      offPrompt();
      offExit();
    };
  }, [sync, applyState, showStarting, setTranscript]);

  const send = useCallback(async (text: string) => {
    await safeAsync(() => sendInput(`${text}\n`), "useSession -> send");
  }, []);

  const kill = useCallback(async () => {
    const result = await safeAsync(killSession, "useSession -> kill");
    // A toast, since the page has usually been closed by the time this is known.
    if (!result?.ok) {
      toaster.toast({
        title: "CachyOS Update",
        body: "The update could not be stopped and may still be running.",
      });
    }
  }, []);

  return { status, transcript, prompt, start, send, kill };
};
