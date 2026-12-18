import { DialogButton, Focusable, TextField } from "@decky/ui";
import { type CSSProperties, type FC, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "../hooks";
import type { Status } from "../types";
import { parseAnsi } from "../utils/ansi";
import { STYLES, UPDATE_COMMAND } from "../utils/constants";

const statusLine = (status: Status): { text: string; style: CSSProperties } => {
  switch (status.kind) {
    case "exited":
      return status.code === 0
        ? { text: "Done.", style: STYLES.statusSuccess }
        : { text: `Exited with code ${status.code}.`, style: STYLES.statusError };
    case "killed":
      return { text: "Killed.", style: STYLES.statusNeutral };
    case "error":
      return { text: status.message, style: STYLES.statusError };
    default:
      return { text: "", style: STYLES.statusNeutral };
  }
};

export const Terminal: FC<{ session: Session }> = ({ session }) => {
  const { status, output, start, send, reset } = session;
  const [input, setInput] = useState("");
  const outputRef = useRef<HTMLDivElement>(null);
  const sendRef = useRef<HTMLDivElement>(null);
  const segments = useMemo(() => parseAnsi(output), [output]);

  // Follow the tail as output streams in. `output` is the trigger, not a value
  // the effect reads, so Biome can't see why it belongs in the dependency list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on every new chunk
  useEffect(() => {
    const box = outputRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [output]);

  const handleSend = () => {
    const text = input;
    setInput("");
    void send(text);
  };

  const isIdle = status.kind === "idle";
  const isRunning = status.kind === "running";

  // The control row only appears once the session is known to be running, after
  // Steam has already picked the page's initial focus, so it's moved here.
  useEffect(() => {
    if (isRunning) sendRef.current?.focus();
  }, [isRunning]);

  const { text: statusText, style: statusStyle } = statusLine(status);

  return (
    <div style={STYLES.terminal}>
      <div ref={outputRef} style={STYLES.outputBox}>
        {segments.length > 0 ? (
          segments.map((segment, i) => (
            // Segments are positional and rebuilt from the whole transcript, so
            // the index is the identity.
            <span key={i} style={segment.style}>
              {segment.text}
            </span>
          ))
        ) : (
          <span style={STYLES.placeholder}>
            {isIdle ? `Press Run to start ${UPDATE_COMMAND}.` : "Starting…"}
          </span>
        )}
      </div>

      {/* Pinned under the output: the box above takes all remaining height. */}
      <Focusable flow-children="horizontal" style={STYLES.controlRow}>
        {isIdle && (
          <>
            <div style={STYLES.spacer} />
            <DialogButton style={STYLES.smallButton} onClick={() => void start()}>
              Run
            </DialogButton>
          </>
        )}

        {isRunning && (
          <>
            <div style={STYLES.inputWrap}>
              <TextField
                placeholder="Input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSend();
                }}
              />
            </div>
            <DialogButton
              ref={sendRef}
              preferredFocus
              style={STYLES.smallButton}
              onClick={handleSend}
            >
              Send
            </DialogButton>
          </>
        )}

        {!isIdle && !isRunning && (
          <>
            <div style={{ ...statusStyle, ...STYLES.spacer }}>{statusText}</div>
            <DialogButton style={STYLES.smallButton} onClick={() => void reset()}>
              Back
            </DialogButton>
          </>
        )}
      </Focusable>
    </div>
  );
};
