import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { isTauri, invoke } from "@tauri-apps/api/core";
GlobalWorkerOptions.workerSrc = workerUrl;

export type Source = {
  doc: PDFDocumentProxy;
  blob: Blob;
  name: string;
  bookmarks: boolean;
  dispose: () => void;
};
export async function loadSource(file: File): Promise<Source> {
  if (!/\.pdf$/i.test(file.name)) throw Error("Choose PDF files only.");
  const bytes = await file.arrayBuffer();
  const blob = new Blob([bytes]);
  const base = new URL("/pdf-assets/", location.href).href;
  const task = getDocument({
    data: bytes,
    standardFontDataUrl: base + "standard_fonts/",
    cMapUrl: base + "cmaps/",
    iccUrl: base + "iccs/",
    wasmUrl: base + "wasm/",
    verbosity: 0,
  });
  let reason = "Could not read the PDF. Check that the file is valid.";
  try {
    const doc = await task.promise;
    const { info } = await doc.getMetadata();
    const meta = info as Record<string, unknown>;
    if (meta.EncryptFilterName) {
      reason = "Protected PDFs are unsupported.";
      throw Error();
    }
    if (
      meta.IsAcroFormPresent ||
      meta.IsXFAPresent ||
      meta.IsSignaturesPresent
    ) {
      reason = "Forms and signed PDFs are unsupported. Use a flattened copy.";
      throw Error();
    }
    if (!doc.numPages) throw Error();
    const bookmarks = Boolean((await doc.getOutline())?.length);
    return {
      doc,
      blob,
      name: file.name,
      bookmarks,
      dispose: () => void task.destroy(),
    };
  } catch (e) {
    void task.destroy();
    throw Error(
      e instanceof Error && e.name === "PasswordException"
        ? "Protected PDFs are unsupported."
        : reason,
    );
  }
}
export async function save(bytes: Uint8Array<ArrayBuffer>, split: boolean) {
  if (isTauri()) return invoke<boolean>("save_export", bytes);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([bytes], { type: split ? "application/zip" : "application/pdf" }),
  );
  a.download = split ? "pages.zip" : "workspace.pdf";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return true;
}
