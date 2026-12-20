import { DialogButton, Focusable, GamepadButton, ScrollPanelGroup, TextField } from "@decky/ui";
import {
  type ComponentProps,
  type CSSProperties,
  type FC,
  type HTMLAttributes,
  memo,
  type RefAttributes,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Session } from "../hooks";
import type { Status } from "../types";
import { parseAnsi } from "../utils/ansi";
import { STYLES, UPDATE_COMMAND } from "../utils/constants";

// @decky/ui's types leave out props that Steam's components do accept. It looks the
// panel up at runtime, so fall back to a plain box should a Steam update hide it.
const ScrollBox = (ScrollPanelGroup ?? "div") as FC<
  HTMLAttributes<HTMLDivElement> & RefAttributes<HTMLDivElement> & { focusable?: boolean }
>;
const FocusableBox = Focusable as FC<ComponentProps<typeof Focusable> & { focusable?: boolean }>;

/** How close to the end, in pixels, still counts as following the output. */
const FOLLOW_MARGIN = 24;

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

/** Memoized so that a redrawn progress bar only re-renders its own line. */
const Line = memo<{ text: string }>(({ text }) => (
  <div>
    {parseAnsi(text).map((segment, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional, so the index is the identity
      <span key={i} style={segment.style}>
        {segment.text}
      </span>
    ))}
    {/* Gives blank lines their height. */}
    {"\n"}
  </div>
));

export const Terminal: FC<{ session: Session }> = ({ session }) => {
  const { status, transcript, prompt, start, send, reset } = session;
  const [input, setInput] = useState("");
  const outputRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const sendRef = useRef<HTMLDivElement>(null);
  const { first, lines } = transcript;
  const hasOutput = lines.some((line) => line !== "");

  // Scrolling up to read stops the output from being followed, until scrolling back
  // down to the end.
  useEffect(() => {
    const box = outputRef.current;
    if (!box) return;
    const onScroll = () => {
      followRef.current = box.scrollHeight - box.scrollTop - box.clientHeight < FOLLOW_MARGIN;
    };
    box.addEventListener("scroll", onScroll);
    return () => box.removeEventListener("scroll", onScroll);
  }, []);

  // Follow the tail as output streams in. This has to be a layout effect: a scroll
  // event seeing the new lines before the box has caught up would look like the user
  // scrolling away. `transcript` is the trigger, not a value
  // the effect reads, so Biome can't see why it belongs in the dependency list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on every update
  useLayoutEffect(() => {
    const box = outputRef.current;
    if (!hasOutput) followRef.current = true;
    if (box && followRef.current) box.scrollTop = box.scrollHeight;
  }, [transcript]);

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
      <ScrollBox ref={outputRef} focusable={false} style={STYLES.outputBox}>
        {hasOutput ? (
          // Focusing the text is what lets the controller scroll it.
          <FocusableBox
            focusable
            noFocusRing
            actionDescriptionMap={{
              [GamepadButton.DIR_UP]: "Scroll up",
              [GamepadButton.DIR_DOWN]: "Scroll down",
            }}
          >
            {lines.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: this is the line's number, which never changes
              <Line key={first + i} text={line} />
            ))}
          </FocusableBox>
        ) : (
          <span style={STYLES.placeholder}>
            {isIdle ? `Press Run to start ${UPDATE_COMMAND}.` : "Starting…"}
          </span>
        )}
      </ScrollBox>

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
                placeholder={prompt === "password" ? "Password" : "Input"}
                bIsPassword={prompt === "password"}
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
