import create from "@neslinesli93/qpdf-wasm";
import wasm from "@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url";
import { zipSync } from "fflate";
import { argumentsFor, type Job } from "./model";

self.onmessage = async ({
  data: { pages, files, split },
}: MessageEvent<Job>) => {
  try {
    const options = {
      locateFile: () => wasm,
      noInitialRun: true,
      printErr: () => {},
    };
    const q = await create(options);
    q.FS.mkdir("/sources");
    q.FS.mount(
      q.WORKERFS,
      {
        blobs: Object.entries(files).map(([id, data]) => ({
          name: id + ".pdf",
          data,
        })),
      },
      "/sources",
    );
    const status = q.callMain(argumentsFor(pages, split));
    if (status !== 0) throw Error();
    const fs = q.FS as typeof q.FS & { readdir(path: string): string[] };
    const names = fs
      .readdir("/")
      .filter((n) => n.startsWith("page-") && n.endsWith(".pdf"));
    if (split && names.length !== Math.ceil(pages.length / split))
      throw Error();
    const bytes = split
      ? zipSync(
          Object.fromEntries(names.map((n) => [n, fs.readFile("/" + n)])),
          { level: 0 },
        )
      : fs.readFile("/out.pdf");
    self.postMessage(bytes, { transfer: [bytes.buffer] });
  } catch {
    self.postMessage(null);
  }
};
