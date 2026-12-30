import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { Dictation } from "./Dictation";
import { useState } from "react";
function Workspace() {
  const [text, setText] = useState("");
  return <Dictation text={text} setText={setText} />;
}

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
        case "record_dictation":
          return new Promise((resolve) => {
            finish = resolve;
          });
        case "recording_status":
          return [45, 61, false];
        case "save_transcript":
          return true;
        case "control_dictation":
          if (args.action === "stop") finish("Guten Morgen");
          if (args.action === "discard") finish(null);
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
  render(<Workspace />);
  await user.click(await screen.findByText("Import model"));
  await screen.findByText("Ready offline");
  expect(invoke).not.toHaveBeenCalledWith(
    "record_dictation",
    expect.anything(),
  );
  await user.selectOptions(screen.getByLabelText("Microphone"), "USB mic");
  await user.selectOptions(screen.getByLabelText("Language"), "de");
  await user.click(screen.getByText("Start recording"));
  expect(invoke).toHaveBeenCalledWith("record_dictation", {
    device: "USB mic",
    language: "de",
  });
  await waitFor(() =>
    expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("45"),
  );
  await user.click(screen.getByText("Stop and transcribe"));
  await screen.findByDisplayValue("Guten Morgen");
  await user.click(screen.getByText("Clear"));
  await user.click(screen.getByText("Clear draft"));
  expect(screen.queryByDisplayValue("Guten Morgen")).toBeNull();
});
it("discards recording on navigation", async () => {
  mockDesktop();
  const view = render(<Workspace />);
  await screen.findByText("Ready offline");
  await userEvent.click(screen.getByText("Start recording"));
  view.unmount();
  expect(invoke).toHaveBeenCalledWith("control_dictation", {
    action: "discard",
  });
});

it("pauses, resumes, appends, copies and exports the edited draft", async () => {
  mockDesktop();
  const user = userEvent.setup();
  render(<Workspace />);
  await screen.findByText("Ready offline");
  const editor = screen.getByRole("textbox", {
    name: "Transcript",
  }) as HTMLTextAreaElement;
  await user.type(editor, "Notizen");
  await user.click(screen.getByText("Start recording"));
  await screen.findByText("01:01 / 30:00");
  await user.click(screen.getByText("Pause"));
  expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("0");
  await user.click(screen.getByText("Resume"));
  await user.click(screen.getByText("Stop and transcribe"));
  expect(editor.value).toBe("Notizen\n\nGuten Morgen");
  await user.type(editor, " Köln!");
  await user.click(screen.getByText("Copy"));
  expect(await navigator.clipboard.readText()).toBe(editor.value);
  for (const format of ["txt", "md"]) {
    await user.selectOptions(screen.getByLabelText("Export format"), format);
    await user.click(screen.getByText("Export"));
    expect(invoke).toHaveBeenCalledWith("save_transcript", {
      text: editor.value,
      format,
    });
  }
});
it("preserves the draft after discard and capture errors", async () => {
  mockDesktop();
  const user = userEvent.setup();
  render(<Workspace />);
  await screen.findByText("Ready offline");
  await user.type(screen.getByRole("textbox"), "Keep me");
  await user.click(screen.getByText("Start recording"));
  await user.click(screen.getByText("Pause"));
  await user.click(screen.getByText("Discard"));
  await screen.findByDisplayValue("Keep me");
  vi.mocked(invoke).mockRejectedValueOnce("Microphone disconnected");
  await user.click(screen.getByText("Start recording"));
  await screen.findByText("Microphone disconnected");
  await screen.findByDisplayValue("Keep me");
});
