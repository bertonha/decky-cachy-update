import { DialogButton, Navigation } from "@decky/ui";
import { type FC, useState } from "react";
import { FaTimes } from "react-icons/fa";
import { useSession } from "../hooks";
import { consumeAutoRun } from "../utils/autoRun";
import { STYLES } from "../utils/constants";
import { Terminal } from "./Terminal";

const close = () => Navigation.NavigateBack();

/**
 * Full-screen view of the backend update session. The page closes itself once
 * a run succeeds; closing it by hand while a run is in progress kills that run.
 * A failed run's transcript survives closing and is restored on the next open.
 */
export const TerminalPage: FC = () => {
  // Read once per mount, so a re-render can't consume someone else's request.
  const [autoStart] = useState(consumeAutoRun);
  const session = useSession({ autoStart, onSuccess: close });

  const handleClose = () => {
    // The backend drops the session as soon as the kill call arrives, so there
    // is no need to wait out the process's SIGTERM grace period before leaving.
    if (session.status.kind === "running") void session.kill();
    close();
  };

  return (
    <div style={STYLES.page}>
      <div style={STYLES.pageHeader}>
        <div style={STYLES.pageTitle}>CachyOS Update</div>
        <DialogButton style={STYLES.closeButton} onClick={handleClose}>
          <FaTimes style={{ marginRight: "6px" }} />
          Close
        </DialogButton>
      </div>
      <Terminal session={session} />
    </div>
  );
};
