/**
 * One-shot hand-off from the quick-access button to the full-screen page:
 * opening the page from there should start an update straight away, while
 * reaching it any other way (e.g. navigating back to it) should not.
 */
let requested = false;

export const requestAutoRun = (): void => {
  requested = true;
};

/** Returns whether an auto-run was requested, clearing the request. */
export const consumeAutoRun = (): boolean => {
  const value = requested;
  requested = false;
  return value;
};
