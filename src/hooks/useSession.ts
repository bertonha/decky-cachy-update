import { useCallback, useEffect, useState } from "react";
import { getState, killSession, onExit, onOutput, sendInput, startSession } from "../api";
import type { Status } from "../types";
import { safeAsync } from "../utils";
import { UPDATE_COMMAND } from "../utils/constants";

export interface Session {
  status: Status;
  output: string;
  start: () => Promise<void>;
  send: (text: string) => Promise<void>;
  kill: () => Promise<void>;
  reset: () => Promise<void>;
}

/**
 * Mirrors the backend session. Output arrives as pushed events rather than by
 * polling; `sync` pulls the authoritative transcript on mount and once a run
 * fails, which also covers anything emitted while the panel was being remounted.
 */
export const useSession = ({ autoStart = false }: { autoStart?: boolean } = {}): Session => {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [output, setOutput] = useState("");

  const sync = useCallback(async (): Promise<Status | undefined> => {
    const state = await safeAsync(getState, "useSession -> sync");
    if (!state) return undefined;
    let next: Status;
    if (state.running) next = { kind: "running" };
    else if (state.exit_code !== null) next = { kind: "exited", code: state.exit_code };
    else if (state.output) next = { kind: "killed" };
    else next = { kind: "idle" };
    setOutput(state.output);
    setStatus(next);
    return next;
  }, []);

  // Discards the finished session on the backend as well, so the transcript and
  // exit code can't be restored by the next sync(); the panel comes back on a
  // clean Run button instead of the previous run's result.
  const reset = useCallback(async () => {
    setOutput("");
    setStatus({ kind: "idle" });
    await safeAsync(killSession, "useSession -> reset");
  }, []);

  const start = useCallback(async () => {
    setOutput("");
    setStatus({ kind: "running" });
    const result = await safeAsync(startSession, "useSession -> start");
    if (!result?.started) {
      setStatus({ kind: "error", message: `Could not start ${UPDATE_COMMAND}.` });
    }
  }, []);

  useEffect(() => {
    const offOutput = onOutput((chunk) => setOutput((prev) => prev + chunk));
    const offExit = onExit((code) => {
      // A successful update has nothing left to report, so the panel returns to
      // its initial state rather than asking for a Back press. A failure keeps
      // its transcript on screen — that output is the only clue to what broke.
      if (code === 0) {
        void reset();
        return;
      }
      setStatus({ kind: "exited", code });
      // Trailing chunks may still be in flight; the backend transcript wins.
      void sync();
    });
    // Auto-start only from a clean slate: never over a run that is still going
    // or a failed transcript the user hasn't dismissed yet.
    void sync().then((initial) => {
      if (autoStart && initial?.kind === "idle") void start();
    });
    return () => {
      offOutput();
      offExit();
    };
  }, [sync, reset, start, autoStart]);

  const send = useCallback(async (text: string) => {
    await safeAsync(() => sendInput(`${text}\n`), "useSession -> send");
  }, []);

  const kill = useCallback(async () => {
    await safeAsync(killSession, "useSession -> kill");
    setStatus({ kind: "killed" });
  }, []);

  return { status, output, start, send, kill, reset };
};
