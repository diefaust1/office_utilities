import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { invoke } from "@tauri-apps/api/core";
import { Dictation } from "./Dictation";
import { useState } from "react";
function Workspace() {
  const [text, setText] = useState("");
  return <Dictation text={text} setText={setText} />;
}

let dispatchOverlay: (event: { payload: number }) => void;
let dispatchDesktop: () => void;
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (_event, listener) => {
    if (_event === "overlay-request") dispatchOverlay = listener;
    else dispatchDesktop = listener;
    return vi.fn();
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  isTauri: () => true,
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  vi.resetAllMocks();
});

function mockDesktop(installed = true, autoPaused = false) {
  let paused = autoPaused;
  let finish: (result: string | null) => void;
  vi.mocked(invoke).mockImplementation(
    async (command, args: any): Promise<any> => {
      switch (command) {
        case "microphones":
          return ["USB mic"];
        case "prepare_model":
          return installed || args.pick;
        case "record_dictation":
          if (args.settings.fromFile)
            return "First new line second question mark";
          return new Promise((resolve) => {
            finish = resolve;
          });
        case "recording_status":
          return {
            level: 45,
            elapsed: 61,
            processing: false,
            autoPaused,
            paused,
            preview: "Preview only",
          };
        case "complete_overlay":
        case "set_overlay":
        case "configure_desktop":
        case "offer_insertion":
        case "hide_to_tray":
        case "save_transcript":
          return true;
        case "control_dictation":
          if (args.action === "resume") {
            autoPaused = false;
            paused = false;
          }
          if (args.action === "pause") paused = true;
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
    settings: {
      language: "de",
      live: true,
      fromFile: false,
      silenceSeconds: 0,
      vocabulary: "",
    },
  });
  await waitFor(() =>
    expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("45"),
  );
  await screen.findByText("Preview only");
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
  await user.type(
    screen.getByRole("textbox", { name: "Transcript" }),
    "Keep me",
  );
  await user.click(screen.getByText("Start recording"));
  await user.click(screen.getByText("Pause"));
  await user.click(screen.getByText("Discard"));
  await screen.findByDisplayValue("Keep me");
  vi.mocked(invoke).mockRejectedValueOnce("Microphone disconnected");
  await user.click(screen.getByText("Start recording"));
  await screen.findByText("Microphone disconnected");
  await screen.findByDisplayValue("Keep me");
});

it("imports a file with local hints and optional commands without starting the mic", async () => {
  mockDesktop();
  const user = userEvent.setup();
  render(<Workspace />);
  await screen.findByText("Ready offline");
  await user.type(screen.getByLabelText("Vocabulary hints"), "Köln, Physik");
  await user.selectOptions(screen.getByLabelText("Pause after silence"), "10");
  await user.click(screen.getByLabelText("Spoken formatting"));
  await user.click(screen.getByText("Transcribe file"));
  expect(invoke).toHaveBeenCalledWith("record_dictation", {
    device: null,
    settings: {
      language: "mixed",
      live: true,
      fromFile: true,
      silenceSeconds: 10,
      vocabulary: "Köln, Physik",
    },
  });
  expect(
    (screen.getByRole("textbox", { name: "Transcript" }) as HTMLTextAreaElement)
      .value,
  ).toBe("First\nsecond?");
  expect(invoke).not.toHaveBeenCalledWith("recording_status");
});

it("shows automatic pause and keeps provisional text out of the editor", async () => {
  mockDesktop(true, true);
  const user = userEvent.setup();
  render(<Workspace />);
  await screen.findByText("Ready offline");
  await user.selectOptions(screen.getByLabelText("Pause after silence"), "5");
  await user.click(screen.getByText("Start recording"));
  await screen.findByText("Paused after silence");
  await screen.findByText("Preview only");
  expect(
    (screen.getByRole("textbox", { name: "Transcript" }) as HTMLTextAreaElement)
      .value,
  ).toBe("");
  await user.click(screen.getByText("Resume"));
  await screen.findByText("Pause");
  await user.click(screen.getByText("Discard"));
  expect(screen.queryByText("Preview only")).toBeNull();
});

it("runs tray commands only after opt-in and disarms on leaving", async () => {
  mockDesktop();
  const user = userEvent.setup();
  const view = render(<Workspace />);
  await screen.findByText("Ready offline");
  await user.click(screen.getByLabelText("Desktop dictation"));
  await user.click(await screen.findByText("Hide to tray"));
  expect(invoke).toHaveBeenCalledWith("hide_to_tray");
  await act(async () => dispatchDesktop());
  await user.click(await screen.findByText("Stop and transcribe"));
  await screen.findByDisplayValue("Guten Morgen");
  expect(invoke).not.toHaveBeenCalledWith("offer_insertion", expect.anything());
  await user.click(screen.getByLabelText("Allow insertion into other apps"));
  await act(async () => dispatchDesktop());
  await user.click(await screen.findByText("Stop and transcribe"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("offer_insertion", {
      text: "Guten Morgen",
    }),
  );
  await user.type(screen.getByRole("textbox", { name: "Transcript" }), "!");
  expect(invoke).toHaveBeenCalledWith("offer_insertion", { text: "" });
  view.unmount();
  expect(invoke).toHaveBeenCalledWith("configure_desktop", {
    active: false,
    insert: false,
  });
});
it("reports shortcut conflicts and leaves recording off", async () => {
  mockDesktop();
  render(<Workspace />);
  await screen.findByText("Ready offline");
  vi.mocked(invoke).mockRejectedValueOnce("Shortcut unavailable");
  await userEvent.click(screen.getByLabelText("Desktop dictation"));
  await screen.findByText("Shortcut unavailable");
  expect(screen.queryByText("Hide to tray")).toBeNull();
  expect(invoke).not.toHaveBeenCalledWith(
    "record_dictation",
    expect.anything(),
  );
});

it("remembers hints locally only on request and can forget them", async () => {
  mockDesktop();
  const user = userEvent.setup();
  const first = render(<Workspace />);
  await screen.findByText("Ready offline");
  const input = screen.getByLabelText("Vocabulary hints");
  await user.type(input, "Köln");
  expect(localStorage.getItem("dictation.savedVocabulary")).toBeNull();
  await user.click(screen.getByText("Save hints locally"));
  first.unmount();
  render(<Workspace />);
  await screen.findByDisplayValue("Köln");
  await user.click(screen.getByText("Forget saved hints"));
  expect(localStorage.getItem("dictation.savedVocabulary")).toBeNull();
  expect(screen.queryByDisplayValue("Köln")).toBeNull();
});

it.each(["auto", "en"])(
  "accepts %s in place of the mixed default",
  async (language) => {
    mockDesktop();
    const user = userEvent.setup();
    render(<Workspace />);
    await screen.findByText("Ready offline");
    await user.selectOptions(screen.getByLabelText("Language"), language);
    await user.click(screen.getByText("Transcribe file"));
    expect(invoke).toHaveBeenCalledWith(
      "record_dictation",
      expect.objectContaining({
        settings: expect.objectContaining({ language }),
      }),
    );
  },
);

it("appends every overlay result and only sends the new paragraph for insertion", async () => {
  vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
  mockDesktop();
  const user = userEvent.setup();
  const view = render(<Workspace />);
  await screen.findByText("Ready offline");
  const draft = screen.getByRole("textbox", { name: "Transcript" });
  await user.type(draft, "Existing");
  await user.click(screen.getByText("Activate overlay"));
  expect(invoke).toHaveBeenCalledWith("set_overlay", { active: true });
  await act(async () => dispatchOverlay({ payload: 7 }));
  expect(invoke).toHaveBeenCalledWith(
    "record_dictation",
    expect.objectContaining({
      settings: expect.objectContaining({
        overlayId: 7,
        language: "mixed",
        fromFile: false,
      }),
    }),
  );
  await user.click(await screen.findByText("Stop and transcribe"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("complete_overlay", {
      id: 7,
      text: "Guten Morgen",
    }),
  );
  expect((draft as HTMLTextAreaElement).value).toBe("Existing\n\nGuten Morgen");
  await act(async () => dispatchOverlay({ payload: 8 }));
  await user.click(await screen.findByText("Discard"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("complete_overlay", {
      id: 8,
      text: null,
    }),
  );
  expect((draft as HTMLTextAreaElement).value).toBe("Existing\n\nGuten Morgen");
  view.unmount();
  expect(invoke).toHaveBeenCalledWith("set_overlay", { active: false });
});
