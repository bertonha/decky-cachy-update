import { render } from "@testing-library/react";
import { cloneElement, type ReactElement, type ReactNode, type Ref } from "react";
import { vi } from "vitest";

// Plain elements in place of Steam's, keeping only the props the tests rely on.
interface Props {
  children?: ReactNode;
  onClick?: () => void;
  ref?: Ref<never>;
}

const Box = ({ children, ref }: Props) => <div ref={ref}>{children}</div>;

export const DialogButton = ({ children, onClick, ref }: Props) => (
  <button type="button" ref={ref} onClick={onClick}>
    {children}
  </button>
);
export const ButtonItem = DialogButton;

// Like Steam's, this passes `type` on and knows nothing of `bIsPassword`.
export const TextField = ({
  type = "text",
  placeholder,
  value,
  onChange,
}: {
  type?: string;
  placeholder?: string;
  value?: string;
  onChange?: () => void;
}) => <input type={type} placeholder={placeholder} value={value} onChange={onChange} />;

export const DialogBodyText = Box;
export const DialogHeader = Box;
export const Focusable = Box;
export const ModalRoot = Box;
export const PanelSection = Box;
export const PanelSectionRow = Box;
export const ScrollPanelGroup = Box;

export const GamepadButton = { DIR_UP: 9, DIR_DOWN: 10 };

export const Navigation = {
  Navigate: vi.fn(),
  NavigateBack: vi.fn(),
  CloseSideMenus: vi.fn(),
};

export const showModal = (modal: ReactElement<{ closeModal?: () => void }>) => {
  const view = render(cloneElement(modal, { closeModal: () => view.unmount() }));
  return { Close: () => view.unmount() };
};
