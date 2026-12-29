import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";
import { unzipSync } from "fflate";
import createQpdf from "@neslinesli93/qpdf-wasm";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const config = require("../src-tauri/tauri.conf.json");

async function fixture(name: string, widths: number[], kind = "plain") {
  const doc = await PDFDocument.create();
  for (const width of widths)
    doc.addPage([width, 500]).drawText("Page " + width, { x: 20, y: 200 });
  if (kind === "form")
    doc.getForm().createTextField("test").addToPage(doc.getPage(0));
  if (kind === "bookmark") {
    const item = doc.context.obj({
      Title: PDFString.of("Start"),
      Dest: [doc.getPage(0).ref, PDFName.of("Fit")],
    });
    const ref = doc.context.register(item);
    const parent = doc.context.register(
      doc.context.obj({ Type: "Outlines", First: ref, Last: ref, Count: 1 }),
    );
    item.set(PDFName.of("Parent"), parent);
    doc.catalog.set(PDFName.of("Outlines"), parent);
  }
  let buffer = Buffer.from(await doc.save());
  if (kind === "protected") {
    const q = await createQpdf({
      locateFile: () =>
        require.resolve("@neslinesli93/qpdf-wasm/dist/qpdf.wasm"),
    });
    const fs = q.FS as typeof q.FS & {
      writeFile: (path: string, data: Uint8Array) => void;
    };
    fs.writeFile("/fixture.pdf", buffer);
    q.callMain([
      "/fixture.pdf",
      "--encrypt",
      "test",
      "test",
      "256",
      "--",
      "/locked.pdf",
    ]);
    buffer = Buffer.from(fs.readFile("/locked.pdf"));
  }
  return { name, mimeType: "application/pdf", buffer };
}
async function download(page: Page, name: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download", { timeout: 8000 }),
    page.getByRole("button", { name, exact: true }).click(),
  ]);
  return readFile(await file.path());
}
async function inspect(data: Uint8Array) {
  const doc = await PDFDocument.load(data);
  return doc.getPages().map((p) => [p.getWidth(), p.getRotation().angle]);
}
test.beforeEach(async ({ page }) => {
  page.on("pageerror", (err) => console.error(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text());
  });
  await page.route("**/*", async (route) => {
    if (new URL(route.request().url()).hostname !== "127.0.0.1")
      return route.abort();
    if (process.env.TEST_DEV || route.request().resourceType() !== "document")
      return route.continue();
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "Content-Security-Policy": config.app.security.csp,
      },
    });
  });
  await page.goto("/#/pdf");
  await expect(page.getByText("Choose PDFs")).toBeVisible();
});
test("preview, reorder, edit, merge, extract and split locally", async ({
  page,
}) => {
  const first = await fixture("first.pdf", [301, 302]);
  const second = await fixture("second.pdf", [303], "bookmark");
  await page.locator("input[type=file]").setInputFiles(first);
  await expect(page.locator("canvas")).toHaveCount(2);
  const dataTransfer = await page.evaluateHandle(
    ({ bytes, name }) => {
      const data = new DataTransfer();
      data.items.add(
        new File([new Uint8Array(bytes)], name, { type: "application/pdf" }),
      );
      return data;
    },
    { bytes: Array.from(second.buffer), name: second.name },
  );
  await page
    .getByRole("heading", { name: "PDF workspace" })
    .dispatchEvent("drop", { dataTransfer });
  await expect(page.getByText(/Bookmarks will/)).toBeVisible();
  await expect(page.locator("canvas").first()).toHaveAttribute("height", "380");
  const card = (i: number) =>
    page.getByRole("button", { name: "Page " + i + " of workspace" });
  await card(3).dragTo(card(1));
  await card(2).click();
  await page.getByText("Duplicate", { exact: true }).click();
  await page.getByText("Rotate", { exact: true }).click();
  await page.getByTitle("Undo", { exact: true }).click();
  await page.getByTitle("Redo", { exact: true }).click();
  await page.getByText("Settings", { exact: true }).click();
  await page.getByRole("link", { name: "PDF workspace" }).click();
  expect(await inspect(await download(page, "Export PDF"))).toEqual([
    [303, 0],
    [301, 0],
    [301, 90],
    [302, 0],
  ]);
  expect(await inspect(await download(page, "Extract"))).toEqual([[301, 90]]);
  await page.getByText("Remove", { exact: true }).click();
  await page.getByRole("button", { name: "Split", exact: true }).click();
  await page.getByLabel("Pages per file").fill("2");
  const files = unzipSync(await download(page, "Save ZIP"));
  expect(Object.keys(files)).toHaveLength(2);
  expect(
    await Promise.all(
      Object.keys(files)
        .sort()
        .map((k) => inspect(files[k])),
    ),
  ).toEqual([
    [
      [303, 0],
      [301, 0],
    ],
    [[302, 0]],
  ]);
  await page.getByTitle("Preview page 1", { exact: true }).click();
  await expect(page.getByRole("dialog").locator("canvas")).toHaveAttribute(
    "height",
    "1800",
  );
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.getByRole("button", { name: "Clear workspace" }).click();
  await expect(page.getByText("Choose PDFs")).toBeVisible();
  expect(await inspect(first.buffer)).toEqual([
    [301, 0],
    [302, 0],
  ]);
});
test("rejects forms and protected documents", async ({ page }) => {
  await page
    .locator("input[type=file]")
    .setInputFiles([
      await fixture("form.pdf", [301], "form"),
      await fixture("locked.pdf", [302], "protected"),
    ]);
  await expect(page.getByRole("alert")).toContainText("Forms");
  await expect(page.getByRole("alert")).toContainText("Protected");
  await expect(page.locator("canvas")).toHaveCount(0);
});

import {
  createServer,
  type ViteDevServer,
  preview,
  type PreviewServer,
} from "vite";
let server: PreviewServer | ViteDevServer;
test.beforeAll(async () => {
  if (process.env.TEST_DEV) {
    server = await createServer({ server: { port: 4181, hmr: false } });
    await server.listen();
    return;
  }
  server = await preview({
    configFile: false,
    preview: { host: "127.0.0.1", port: 4181, strictPort: true },
  });
});
test.afterAll(async () => {
  await server?.close();
});
