import { Navigation } from "@decky/ui";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { QuickAccessPanel, TerminalPage } from "../../src/components";
import * as fake from "./fakes/backend";

/** Lets pending calls to the backend finish. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

const press = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};

const openPage = () => render(<TerminalPage />);

const expectRunning = () => {
  expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Run( again)?$/ })).toBeNull();
};

beforeEach(() => {
  fake.resetBackend();
  vi.mocked(Navigation.Navigate).mockImplementation(() => void openPage());
  render(<QuickAccessPanel />);
});

afterEach(cleanup);

describe("Run update starts an update without another press", () => {
  test("the first time", async () => {
    await press("Run update");
    expectRunning();
    expect(fake.backend.start_session).toHaveBeenCalledTimes(1);
  });

  test("when Steam creates the page twice", async () => {
    vi.mocked(Navigation.Navigate).mockImplementation(() => {
      openPage().unmount();
      openPage();
    });
    await press("Run update");
    expectRunning();
  });

  test("when the page is already open", async () => {
    openPage();
    await settle();
    vi.mocked(Navigation.Navigate).mockImplementation(() => {});
    await press("Run update");
    expectRunning();
  });

  test("when the last run failed", async () => {
    fake.setState({ lines: ["it broke"], exit_code: 1 });
    await press("Run update");
    expectRunning();
    expect(screen.queryByText("it broke")).toBeNull();
  });

  test("while an earlier run is still stopping", async () => {
    fake.holdStart();
    await press("Run update");
    expectRunning();
  });

  test("again after a successful one", async () => {
    await press("Run update");
    await act(async () => fake.exit(0));
    await settle();
    vi.mocked(Navigation.Navigate).mockImplementation(() => {});
    await press("Run update");
    expectRunning();
  });
});

test("Run update shows a run that is already going", async () => {
  fake.setState({ running: true, lines: ["halfway there"] });
  await press("Run update");
  expectRunning();
  expect(screen.getByText("halfway there")).toBeTruthy();
});

test("the page closes after a success and stays after a failure", async () => {
  await press("Run update");
  await act(async () => {
    fake.output("it broke");
    fake.exit(1);
  });
  await settle();
  expect(screen.getByText("it broke")).toBeTruthy();
  expect(screen.getByText("Exited with code 1.")).toBeTruthy();
  expect(Navigation.NavigateBack).not.toHaveBeenCalled();

  await press("Run again");
  expectRunning();
  expect(screen.queryByText("it broke")).toBeNull();
  await act(async () => fake.exit(0));
  expect(Navigation.NavigateBack).toHaveBeenCalledTimes(1);
});

test("the input is masked only while a password is asked for", async () => {
  await press("Run update");
  expect(screen.getByPlaceholderText("Input").getAttribute("type")).toBe("text");
  await act(async () => fake.waitFor("password"));
  expect(screen.getByPlaceholderText("Password").getAttribute("type")).toBe("password");
  await act(async () => fake.waitFor(null));
  expect(screen.getByPlaceholderText("Input").getAttribute("type")).toBe("text");
});

test("the input is not masked when asked to press a key", async () => {
  await press("Run update");
  await act(async () => fake.waitFor("key"));
  expect(screen.getByPlaceholderText("Input").getAttribute("type")).toBe("text");
});

describe('at "Press enter to quit"', () => {
  test("Close closes without asking", async () => {
    await press("Run update");
    await act(async () => fake.waitFor("key"));
    await press("Close");
    expect(screen.queryByText("Update in progress")).toBeNull();
    expect(fake.backend.kill_session).toHaveBeenCalledTimes(1);
    expect(Navigation.NavigateBack).toHaveBeenCalledTimes(1);
  });

  test("a question that was already open goes away", async () => {
    await press("Run update");
    await press("Close");
    expect(screen.getByText("Update in progress")).toBeTruthy();
    await act(async () => fake.waitFor("key"));
    expect(screen.queryByText("Update in progress")).toBeNull();
    expectRunning();
  });
});

describe("closing the page during a run", () => {
  beforeEach(async () => {
    await press("Run update");
    await press("Close");
  });

  test("Continue leaves it running", async () => {
    await press("Continue");
    expectRunning();
    expect(screen.queryByText("Update in progress")).toBeNull();
    expect(fake.backend.kill_session).not.toHaveBeenCalled();
    expect(Navigation.NavigateBack).not.toHaveBeenCalled();
  });

  test("Stop and close stops it", async () => {
    await press("Stop and close");
    expect(fake.backend.kill_session).toHaveBeenCalledTimes(1);
    expect(Navigation.NavigateBack).toHaveBeenCalledTimes(1);
  });
});
