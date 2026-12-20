import { DialogBodyText, DialogButton, DialogHeader, Focusable, ModalRoot } from "@decky/ui";
import type { FC } from "react";
import { STYLES } from "../utils/constants";

interface CloseDialogProps {
  onStop: () => void;
  /** Passed in by showModal. */
  closeModal?: () => void;
}

/**
 * Asks before closing the page stops a run. Not a ConfirmModal, whose focused button
 * is the confirming one: here both that and B have to be the harmless answer.
 */
export const CloseDialog: FC<CloseDialogProps> = ({ onStop, closeModal }) => (
  <ModalRoot closeModal={closeModal} onCancel={closeModal}>
    <DialogHeader>Update in progress</DialogHeader>
    <DialogBodyText>Stopping now can leave the system partially updated.</DialogBodyText>
    <Focusable flow-children="horizontal" style={STYLES.controlRow}>
      <DialogButton preferredFocus onClick={() => closeModal?.()}>
        Continue
      </DialogButton>
      <DialogButton
        onClick={() => {
          closeModal?.();
          onStop();
        }}
      >
        Stop and close
      </DialogButton>
    </Focusable>
  </ModalRoot>
);
