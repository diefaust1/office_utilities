import { expect, test } from "@playwright/test";
import { preview } from "vite";

test("dictation help works by hover, click and keyboard without changing settings", async ({
  page,
}) => {
  const server = await preview({
    configFile: false,
    preview: { host: "127.0.0.1", port: 4182, strictPort: true },
  });
  try {
    await page.addInitScript(() => {
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          metadata: { currentWindow: { label: "main" } },
          transformCallback: () => 1,
          invoke: async (name: string) => {
            if (name === "microphones") return ["USB mic"];
            if (name === "get_theme") return "system";
            return true;
          },
        },
      });
    });
    await page.setViewportSize({ width: 1150, height: 760 });
    await page.goto("http://127.0.0.1:4182/#/dictation");
    await expect(page.getByText("Ready offline")).toBeVisible();
    const tip = page.getByRole("tooltip");
    const help = (topic: string) =>
      page.getByRole("button", { name: "Help for " + topic, exact: true });
    await expect(page.getByText(/Pause briefly/)).toHaveCount(0);
    await help("language").hover();
    await expect(tip).toContainText("Pause briefly");
    await page.mouse.move(300, 300, { steps: 10 });
    await expect(tip).toHaveCount(0);
    await page.getByLabel("Language", { exact: true }).selectOption("auto");
    await page.getByLabel("Language", { exact: true }).focus();
    await page.keyboard.press("Shift+Tab");
    await expect(tip).toContainText("one main language");
    await page.keyboard.press("Escape");
    await expect(tip).toHaveCount(0);
    await page.setViewportSize({ width: 720, height: 520 });
    await help("spoken formatting").click();
    await expect(tip).toContainText("neue zeile");
    await expect(
      page.getByRole("checkbox", { name: "Spoken formatting" }),
    ).not.toBeChecked();
    await expect(page.getByText(/Say these phrases/).first()).toBeInViewport({
      ratio: 1,
    });
    await page.keyboard.press("Escape");
    await expect(tip).toHaveCount(0);
    await help("the transcript").hover();
    await expect(tip).toContainText("clipboard");
  } finally {
    await server.close();
  }
});
