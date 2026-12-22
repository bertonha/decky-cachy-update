import { Navigation } from "@decky/ui";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { QuickAccessPanel } from "../../src/components/QuickAccessPanel";
import { TerminalPage } from "../../src/components/TerminalPage";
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
  await settle();
  expect(Navigation.NavigateBack).toHaveBeenCalledTimes(1);
});

test("the page stays after a run that exits with 0 but reports an error", async () => {
  await press("Run update");
  await act(async () => {
    fake.output(
      "\x1b[33m==> WARNING:\x1b[0m\x1b[1m An error has occurred during the update process",
    );
    fake.exit(0);
  });
  await settle();
  expect(screen.getByText(/An error has occurred/)).toBeTruthy();
  expect(screen.getByText("Finished with errors or warnings.")).toBeTruthy();
  expect(fake.backend.kill_session).not.toHaveBeenCalled();
  expect(Navigation.NavigateBack).not.toHaveBeenCalled();
});

test("the page keeps its last view while it closes after a success", async () => {
  await press("Run update");
  await act(async () => fake.output("all done"));
  await press("Close");
  await act(async () => fake.exit(0));
  await settle();
  expect(fake.backend.kill_session).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Update in progress")).toBeNull();
  expect(screen.getByText("all done")).toBeTruthy();
  expectRunning();
});

test("the input is masked only while a password is asked for", async () => {
  await press("Run update");
  expect(screen.getByPlaceholderText("Input").getAttribute("type")).toBe("text");
  await act(async () => fake.waitFor("password"));
  expect(screen.getByPlaceholderText("Password").getAttribute("type")).toBe("password");
  await act(async () => fake.waitFor(null));
  expect(screen.getByPlaceholderText("Input").getAttribute("type")).toBe("text");
});

describe("sending input", () => {
  const type = (text: string) =>
    fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
  const shown = () => screen.getByRole<HTMLInputElement>("textbox").value;

  beforeEach(() => press("Run update"));

  test("with the button", async () => {
    type("y");
    await press("Send");
    expect(fake.backend.send_input.mock.calls).toEqual([["y\n"]]);
    expect(shown()).toBe("");
  });

  test("with Enter", async () => {
    type("y");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    await settle();
    expect(fake.backend.send_input.mock.calls).toEqual([["y\n"]]);
    expect(shown()).toBe("");
  });

  test("what was typed early is kept when a password is asked for", async () => {
    type("hunter2");
    await act(async () => fake.waitFor("password"));
    expect(screen.getByPlaceholderText<HTMLInputElement>("Password").value).toBe("hunter2");
  });

  test("an unsent password is cleared once its prompt ends", async () => {
    await act(async () => fake.waitFor("password"));
    fireEvent.change(screen.getByPlaceholderText("Password"), { target: { value: "hunter2" } });
    await act(async () => fake.waitFor(null));
    expect(shown()).toBe("");
  });
});

describe("output that changes in part", () => {
  beforeEach(async () => {
    await press("Run update");
    await act(async () => fake.output("one", "two 10%"));
    fake.backend.get_state.mockClear();
  });

  test("is applied to what is there", async () => {
    await act(async () => fake.partialOutput(["one", "two 100%", "three"], 0, 1));
    expect(screen.getByText("one")).toBeTruthy();
    expect(screen.getByText("two 100%")).toBeTruthy();
    expect(screen.getByText("three")).toBeTruthy();
    expect(screen.queryByText("two 10%")).toBeNull();
    expect(fake.backend.get_state).not.toHaveBeenCalled();
  });

  test("drops the oldest lines", async () => {
    await act(async () => fake.partialOutput(["two 10%", "three"], 1, 2));
    expect(screen.queryByText("one")).toBeNull();
    expect(screen.getByText("two 10%")).toBeTruthy();
    expect(screen.getByText("three")).toBeTruthy();
    expect(fake.backend.get_state).not.toHaveBeenCalled();
  });

  test("is fetched whole when an update was missed", async () => {
    await act(async () => fake.partialOutput(["one", "two 100%", "three", "four"], 0, 3));
    await settle();
    expect(fake.backend.get_state).toHaveBeenCalledTimes(1);
    expect(screen.getByText("three")).toBeTruthy();
    expect(screen.getByText("four")).toBeTruthy();
  });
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

const pressB = async () => {
  fireEvent.keyDown(screen.getByRole("button", { name: "Close" }), { key: "Escape" });
  await settle();
};

test("B closes the page when nothing is running", async () => {
  openPage();
  await settle();
  await pressB();
  expect(screen.queryByText("Update in progress")).toBeNull();
  expect(Navigation.NavigateBack).toHaveBeenCalledTimes(1);
});

describe.each([
  ["the button", () => press("Close")],
  ["B", pressB],
])("closing the page during a run with %s", (_, closePage) => {
  beforeEach(async () => {
    await press("Run update");
    await closePage();
  });

  test("asks first", () => {
    expect(screen.getByText("Update in progress")).toBeTruthy();
    expect(Navigation.NavigateBack).not.toHaveBeenCalled();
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
