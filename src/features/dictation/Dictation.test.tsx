import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { Dictation } from "./Dictation";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  isTauri: () => true,
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function mockDesktop(installed = true) {
  let finish: (result: string | null) => void;
  vi.mocked(invoke).mockImplementation(
    async (command, args: any): Promise<any> => {
      switch (command) {
        case "microphones":
          return ["USB mic"];
        case "prepare_model":
          return installed || args.pick;
        case "record_test":
          return new Promise((resolve) => {
            finish = resolve;
          });
        case "mic_level":
          return 45;
        case "stop_test":
          finish(args.discard ? null : "Guten Morgen");
          return;
        default:
          throw Error(command);
      }
    },
  );
}
it("requires a local model and explicit recording, then checks the selected input and language", async () => {
  mockDesktop(false);
  const user = userEvent.setup();
  render(<Dictation />);
  await user.click(await screen.findByText("Import model"));
  await screen.findByText("Ready offline");
  expect(invoke).not.toHaveBeenCalledWith("record_test", expect.anything());
  await user.selectOptions(screen.getByLabelText("Microphone"), "USB mic");
  await user.selectOptions(screen.getByLabelText("Language"), "de");
  await user.click(screen.getByText("Start microphone test"));
  expect(invoke).toHaveBeenCalledWith("record_test", {
    device: "USB mic",
    language: "de",
  });
  await waitFor(() =>
    expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("45"),
  );
  await user.click(screen.getByText("Stop and check"));
  await screen.findByText("Guten Morgen");
  await user.click(screen.getByText("Clear"));
  expect(screen.queryByText("Guten Morgen")).toBeNull();
});
it("discards recording on navigation", async () => {
  mockDesktop();
  const view = render(<Dictation />);
  await screen.findByText("Ready offline");
  await userEvent.click(screen.getByText("Start microphone test"));
  view.unmount();
  expect(invoke).toHaveBeenCalledWith("stop_test", { discard: true });
});
