import type { CSSProperties } from "react";

/** Display-only; the backend owns the command it actually runs. */
export const UPDATE_COMMAND = "cachy-update";

/** Full-screen route registered with Decky's router. */
export const PAGE_ROUTE = "/cachy-update";

export const STYLES = {
  outputBox: {
    padding: "8px",
    backgroundColor: "var(--decky-selected-ui-bg)",
    borderRadius: "4px",
    border: "1px solid var(--decky-border-color)",
    fontSize: "13px",
    fontFamily: "monospace",
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
    // Fills whatever the header and control row leave, scrolling internally.
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
  },
  page: {
    // Clears the Steam top bar and bottom button-hint footer.
    padding: "48px 24px 80px",
    height: "100vh",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  terminal: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
  },
  pageHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: "12px",
    flexShrink: 0,
  },
  pageTitle: { fontSize: "20px", fontWeight: "bold" },
  closeButton: {
    width: "auto",
    minWidth: "0",
    padding: "8px 16px",
    display: "flex",
    alignItems: "center",
  },
  controlRow: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    marginTop: "8px",
    flexShrink: 0,
  },
  inputWrap: { flex: 1, minWidth: 0 },
  spacer: { flex: 1 },
  smallButton: {
    width: "auto",
    minWidth: "72px",
    padding: "6px 14px",
    fontSize: "13px",
  },
  placeholder: { color: "#888" },
  statusSuccess: { color: "#22c55e", fontWeight: "bold", fontSize: "13px" },
  statusError: { color: "#ef4444", fontWeight: "bold", fontSize: "13px" },
  statusNeutral: { color: "#e0e0e0", fontSize: "13px" },
} satisfies Record<string, CSSProperties>;
