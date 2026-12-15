import { DialogButton, Navigation } from "@decky/ui";
import type { FC } from "react";
import { FaTimes } from "react-icons/fa";
import { STYLES } from "../utils/constants";
import { Terminal } from "./Terminal";

/**
 * Full-screen view of the backend update session. Closing only leaves the
 * page: a run in progress keeps going and is restored on the next open.
 */
export const TerminalPage: FC = () => (
  <div style={STYLES.page}>
    <div style={STYLES.pageHeader}>
      <div style={STYLES.pageTitle}>CachyOS Update</div>
      <DialogButton style={STYLES.closeButton} onClick={() => Navigation.NavigateBack()}>
        <FaTimes style={{ marginRight: "6px" }} />
        Close
      </DialogButton>
    </div>
    <Terminal />
  </div>
);
