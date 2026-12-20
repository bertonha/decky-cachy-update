import { toaster } from "@decky/api";
import { Navigation } from "@decky/ui";
import { PAGE_ROUTE } from "./constants";
import { isPageOpen } from "./pageOpen";

/** Announces the end of a run; tapping the toast opens its output if it's still kept. */
export const notifyExit = (code: number): void => {
  const pageOpen = isPageOpen();
  // The page keeps a failure on screen, but closes itself on success.
  if (pageOpen && code !== 0) return;
  toaster.toast({
    title: "CachyOS Update",
    body: code === 0 ? "Update finished." : `Update failed with code ${code}.`,
    onClick: pageOpen ? undefined : () => Navigation.Navigate(PAGE_ROUTE),
  });
};
