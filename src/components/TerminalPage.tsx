import { DialogButton, Focusable, Navigation, showModal } from "@decky/ui";
import { type FC, useEffect, useRef } from "react";
import { FaTimes } from "react-icons/fa";
import { useSession } from "../hooks/useSession";
import { STYLES } from "../utils/constants";
import { CloseDialog } from "./CloseDialog";
import { Terminal } from "./Terminal";

const close = () => Navigation.NavigateBack();

/**
 * Full-screen view of the backend update session. The page closes itself once
 * a run succeeds; closing it by hand, with the button or B, while a run is in
 * progress stops that run, after asking.
 * A failed run's transcript stays until another run starts.
 */
export const TerminalPage: FC = () => {
  const session = useSession({ onSuccess: close });

  const isRunning = session.status.kind === "running";
  const modalRef = useRef<ReturnType<typeof showModal> | null>(null);

  // Nothing is being installed while the run waits for a key, so it can just be stopped.
  const needsAsking = isRunning && session.prompt !== "key";

  // The question is moot once the run ends or the page goes away, and answering
  // it late would navigate back a second time.
  useEffect(() => {
    if (!needsAsking) return;
    return () => {
      modalRef.current?.Close();
      modalRef.current = null;
    };
  }, [needsAsking]);

  const stopAndClose = () => {
    // Stopping can take a while; the backend sees it through on its own, and holds
    // back any new run until it's done.
    void session.kill();
    close();
  };

  const handleClose = () => {
    if (needsAsking) modalRef.current = showModal(<CloseDialog onStop={stopAndClose} />);
    else if (isRunning) stopAndClose();
    else close();
  };

  return (
    <Focusable style={STYLES.page} onCancelButton={handleClose} onCancelActionDescription="Close">
      <div style={STYLES.pageHeader}>
        <div style={STYLES.pageTitle}>CachyOS Update</div>
        <DialogButton style={STYLES.closeButton} onClick={handleClose}>
          <FaTimes style={{ marginRight: "6px" }} />
          Close
        </DialogButton>
      </div>
      <Terminal session={session} />
    </Focusable>
  );
};
