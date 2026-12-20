/**
 * Whether the full-screen page is on screen, so that a run's result is only
 * announced when the page isn't there to show it.
 */
let open = false;

export const setPageOpen = (value: boolean): void => {
  open = value;
};

export const isPageOpen = (): boolean => open;
