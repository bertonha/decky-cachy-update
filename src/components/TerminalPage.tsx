import { ConfirmModal, DialogButton, Navigation, showModal } from "@decky/ui";
import { type FC, useEffect, useRef, useState } from "react";
import { FaTimes } from "react-icons/fa";
import { useSession } from "../hooks";
import { consumeAutoRun } from "../utils/autoRun";
import { STYLES } from "../utils/constants";
import { setPageOpen } from "../utils/pageOpen";
import { Terminal } from "./Terminal";

const close = () => Navigation.NavigateBack();

/**
 * Full-screen view of the backend update session. The page closes itself once
 * a run succeeds; closing it by hand while a run is in progress asks whether to
 * leave that run going in the background or stop it.
 * A failed run's transcript survives closing and is restored on the next open.
 */
export const TerminalPage: FC = () => {
  // Read once per mount, so a re-render can't consume someone else's request.
  const [autoStart] = useState(consumeAutoRun);
  const session = useSession({ autoStart, onSuccess: close });

  useEffect(() => {
    setPageOpen(true);
    return () => setPageOpen(false);
  }, []);

  const isRunning = session.status.kind === "running";
  const modalRef = useRef<ReturnType<typeof showModal> | null>(null);

  // The question is moot once the run ends or the page goes away, and answering
  // it late would navigate back a second time.
  useEffect(() => {
    if (!isRunning) return;
    return () => {
      modalRef.current?.Close();
      modalRef.current = null;
    };
  }, [isRunning]);

  const handleClose = () => {
    if (!isRunning) {
      close();
      return;
    }
    modalRef.current = showModal(
      <ConfirmModal
        strTitle="Update in progress"
        strDescription="Stopping now can leave the system partially updated. You can close this page and let the update finish in the background; Run update brings it back."
        strOKButtonText="Keep running"
        strMiddleButtonText="Stop update"
        strCancelButtonText="Cancel"
        onOK={close}
        onMiddleButton={() => {
          modalRef.current?.Close();
          // Stopping can take a while; the backend sees it through on its own,
          // and holds back any new run until it's done.
          void session.kill();
          close();
        }}
      />,
    );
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
