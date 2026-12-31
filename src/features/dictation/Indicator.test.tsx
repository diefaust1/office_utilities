import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { Indicator } from "./Indicator";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("keeps the ordinary recording indicator passive", async () => {
  vi.mocked(invoke).mockResolvedValue(["Recording", 3, false]);
  render(<Indicator />);
  await screen.findByText("00:03");
  expect(screen.queryByRole("button")).toBeNull();
});

it("starts, stops and closes from the bar and blocks new input while processing", async () => {
  let phase = "Ready";
  vi.mocked(invoke).mockImplementation(async (command): Promise<any> =>
    command === "indicator_status" ? [phase, 5, true] : undefined,
  );
  render(<Indicator />);
  fireEvent.click(await screen.findByText("Dictate"));
  expect(invoke).toHaveBeenCalledWith("overlay_action", { action: "start" });
  phase = "Recording";
  fireEvent.click(await screen.findByText("Stop"));
  expect(invoke).toHaveBeenCalledWith("overlay_action", { action: "stop" });
  phase = "Transcribing";
  await screen.findByText("Transcribing");
  for (const control of screen.getAllByRole("button")) {
    expect((control as HTMLButtonElement).disabled).toBe(true);
  }
  phase = "Transcript only";
  await screen.findByText(phase);
  fireEvent.click(screen.getByLabelText("Close overlay"));
  expect(invoke).toHaveBeenCalledWith("overlay_action", { action: "close" });
});
