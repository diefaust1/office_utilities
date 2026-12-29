import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { App } from "./App";
import { invoke, isTauri } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  localStorage.clear();
});
function openPage(route = "/") {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <App />
    </MemoryRouter>,
  );
}

it("opens both planned tools and returns to the dashboard", async () => {
  const user = userEvent.setup();
  openPage();
  for (const name of ["PDF workspace", "Test cover sheets"]) {
    await user.click(
      screen.getByRole("link", { name: new RegExp(name + ".*View plans") }),
    );
    expect(screen.getByRole("heading", { name })).toBeTruthy();
    expect(screen.getByText(/isn't available yet/)).toBeTruthy();
    await user.click(screen.getByRole("navigation").querySelector("a")!);
    expect(screen.getByRole("heading", { name: "Dashboard" })).toBeTruthy();
  }
});
it("restores a browser preview preference after a remount", async () => {
  const user = userEvent.setup();
  const view = openPage("/settings");
  await user.click(await screen.findByRole("button", { name: "dark" }));
  view.unmount();
  openPage("/settings");
  await screen.findByRole("button", { name: "dark", pressed: true });
  expect(document.documentElement.dataset.theme).toBe("dark");
});
it("uses the desktop bridge and reports a failed save", async () => {
  vi.mocked(isTauri).mockReturnValue(true);
  vi.mocked(invoke)
    .mockResolvedValueOnce("light")
    .mockRejectedValueOnce(new Error());
  openPage("/settings");
  await screen.findByRole("button", { name: "light", pressed: true });
  await userEvent.click(screen.getByRole("button", { name: "dark" }));
  await screen.findByRole("alert");
  expect(invoke).toHaveBeenCalledWith("set_theme", { theme: "dark" });
  await waitFor(() =>
    expect(document.documentElement.dataset.theme).toBe("light"),
  );
});
