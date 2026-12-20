import { vi } from "vitest";
import { backend, listeners } from "./backend";

type Listener = (...args: never[]) => void;

export const callable =
  (name: keyof typeof backend) =>
  (...args: unknown[]) =>
    (backend[name] as (...args: unknown[]) => Promise<unknown>)(...args);

export const addEventListener = (event: string, listener: Listener) => {
  listeners.set(event, (listeners.get(event) ?? new Set()).add(listener));
  return listener;
};

export const removeEventListener = (event: string, listener: Listener) => {
  listeners.get(event)?.delete(listener);
};

export const toaster = { toast: vi.fn() };
