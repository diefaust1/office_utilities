import { useEffect, useRef, useState } from "react";
import {
  FilePlus2,
  Files,
  Download,
  Undo2,
  Redo2,
  Copy,
  RotateCw,
  Trash2,
  ArrowLeft,
  ArrowRight,
  ZoomIn,
  X,
  Scissors,
} from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  commit,
  edit,
  empty,
  move,
  travel,
  type Page,
  type Job,
} from "./model";
import { loadSource, save, type Source } from "./documents";
import { Thumbnail } from "./Thumbnail";

export default function PdfWorkspace() {
  const [history, set] = useState(empty);
  const { pages, selected } = history.current;
  const sources = useRef(new Map<number, Source>()).current;
  const counter = useRef(0);
  const next = () => ++counter.current;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const [error, fail] = useState("");
  const [notice, report] = useState("");
  const [over, highlight] = useState(-1);
  const [preview, show] = useState<Page>();
  const confirmation = useRef<HTMLDialogElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [split, setSplit] = useState(false);
  const [size, resize] = useState(1);
  const worker = useRef<Worker | null>(null);
  const anchor = useRef<number>(0);
  const indices = new Set(selected);
  const chosen = pages.filter((p) => indices.has(p.id));
  const index = pages.findIndex((p) => indices.has(p.id));
  const active = new Set(pages.map((p) => p.source));
  useEffect(
    () => () => {
      worker.current?.terminate();
      for (const source of sources.values()) source.dispose();
    },
    [sources],
  );
  function message(text = "") {
    fail("");
    report(text);
  }
  function clear() {
    for (const source of sources.values()) source.dispose();
    sources.clear();
    set(empty);
    message();
    setSplit(false);
    resize(1);
  }
  async function add(files: File[]) {
    if (busy || !files.length) return;
    message();
    setBusy("Opening PDFs…");
    const added: Page[] = [];
    const errors: string[] = [];
    for (const file of files) {
      try {
        const source = await loadSource(file);
        const id = next();
        sources.set(id, source);
        for (let number = 1; number <= source.doc.numPages; number++)
          added.push({ id: next(), source: id, number, rotation: 0 });
      } catch (e) {
        errors.push(
          file.name +
            " — " +
            (e instanceof Error ? e.message : "Cannot open file."),
        );
      }
    }
    if (added.length) set(commit(history, [...pages, ...added]));
    fail(errors.join(" "));
    setBusy("");
  }
  function select(ids: number[]) {
    set({ ...history, current: { pages, selected: ids } });
  }
  function toggle(p: Page, i: number, shift: boolean) {
    const start = pages.findIndex((item) => item.id === anchor.current);
    if (shift && start >= 0)
      select(
        pages
          .slice(Math.min(start, i), Math.max(start, i) + 1)
          .map((item) => item.id),
      );
    else {
      anchor.current = p.id;
      select(
        indices.has(p.id)
          ? selected.filter((id) => id !== p.id)
          : [...selected, p.id],
      );
    }
  }
  function cancel() {
    worker.current?.terminate();
    worker.current = null;
    setBusy("");
    message("Export cancelled.");
  }
  function output(list: Page[], chunk = 0) {
    if (!list.length || busy) return;
    message();
    const w = new Worker(new URL("./export.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.current = w;
    setBusy("Preparing export…");
    const failed = () => {
      w.terminate();
      worker.current = null;
      setBusy("");
      fail("PDF export failed. Check the source files and try again.");
    };
    w.onerror = failed;
    w.onmessage = async ({
      data,
    }: MessageEvent<Uint8Array<ArrayBuffer> | null>) => {
      if (!data) return failed();
      w.terminate();
      worker.current = null;
      setBusy("Saving…");
      try {
        report(
          (await save(data, !!chunk))
            ? "Export prepared."
            : "Export cancelled.",
        );
      } catch (e) {
        fail(typeof e === "string" ? e : "Could not save your export.");
      } finally {
        setBusy("");
      }
    };
    const files: Job["files"] = {};
    for (const page of list)
      files[page.source] = sources.get(page.source)!.blob;
    w.postMessage({ pages: list, files, split: chunk } satisfies Job);
  }
  const action = (type: "rotate" | "remove" | "duplicate") =>
    set(edit(history, type, next));
  return (
    <section
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes("Files")) highlight(-2);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          highlight(-1);
      }}
      onDrop={(e) => {
        e.preventDefault();
        highlight(-1);
        if (confirmation.current?.open || dialog.current?.open) return;
        void add(Array.from(e.dataTransfer.files));
      }}
      className={
        over === -2 ? "outline-2 outline-dashed outline-primary rounded-xl" : ""
      }
    >
      <input
        type="file"
        ref={input}
        hidden
        multiple
        accept=".pdf,application/pdf"
        onChange={(e) => {
          void add(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <div className="flex items-center justify-between flex-wrap gap-3 mb-5">
        <div>
          <h1>PDF workspace</h1>
          <p className="text-sm">
            {pages.length
              ? pages.length +
                " pages · " +
                active.size +
                " source files · " +
                selected.length +
                " selected"
              : "Arrange pages and export a new document."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {sources.size > 0 && (
            <Button
              disabled={!!busy}
              variant="ghost"
              onClick={() => {
                confirmation.current?.showModal();
              }}
            >
              Clear
            </Button>
          )}
          {pages.length > 0 && (
            <>
              <Button
                variant="outline"
                disabled={!!busy}
                onClick={() => input.current?.click()}
              >
                <FilePlus2 />
                Add PDFs
              </Button>
              <Button disabled={!!busy} onClick={() => output(pages)}>
                <Download />
                Export PDF
              </Button>
            </>
          )}
        </div>
      </div>
      <div aria-live="polite" className="text-sm">
        {busy || notice}{" "}
        {busy === "Preparing export…" && (
          <Button variant="outline" onClick={cancel}>
            Cancel
          </Button>
        )}
      </div>
      {error && (
        <div
          role="alert"
          className="my-3 rounded-lg bg-orange-100 text-orange-950 p-3 break-words"
        >
          {error}
        </div>
      )}
      {Array.from(active).some((id) => sources.get(id)?.bookmarks) && (
        <p className="mb-3 text-sm">
          Bookmarks will be omitted from the exported PDFs.
        </p>
      )}
      <fieldset disabled={!!busy} className="min-w-0">
        {!!sources.size && (
          <div className="card flex flex-wrap gap-1 items-center p-2 mb-4">
            <Button
              variant="ghost"
              size="icon"
              title="Undo"
              disabled={!history.past.length}
              onClick={() => set(travel(history, true))}
            >
              <Undo2 />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title="Redo"
              disabled={!history.future.length}
              onClick={() => set(travel(history, false))}
            >
              <Redo2 />
            </Button>
            <Button
              variant="ghost"
              disabled={!pages.length}
              onClick={() =>
                select(
                  chosen.length === pages.length ? [] : pages.map((p) => p.id),
                )
              }
            >
              {chosen.length && chosen.length === pages.length
                ? "Deselect all"
                : "Select all"}
            </Button>
            <Button
              variant="ghost"
              disabled={!chosen.length}
              onClick={() => action("rotate")}
            >
              <RotateCw />
              Rotate
            </Button>
            <Button
              variant="ghost"
              disabled={!chosen.length}
              onClick={() => action("duplicate")}
            >
              <Copy />
              Duplicate
            </Button>
            <Button
              variant="ghost"
              disabled={!chosen.length}
              onClick={() => action("remove")}
            >
              <Trash2 />
              Remove
            </Button>
            <Button
              variant="ghost"
              disabled={!chosen.length}
              onClick={() => output(chosen)}
            >
              <Download />
              Extract
            </Button>
            <Button
              variant="ghost"
              disabled={!pages.length}
              aria-expanded={split}
              onClick={() => setSplit(!split)}
            >
              <Scissors />
              Split
            </Button>
            {chosen.length === 1 && (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  title="Move earlier"
                  disabled={index === 0}
                  onClick={() => set(move(history, index, index - 1))}
                >
                  <ArrowLeft />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  title="Move later"
                  disabled={index === pages.length - 1}
                  onClick={() => set(move(history, index, index + 1))}
                >
                  <ArrowRight />
                </Button>
              </>
            )}
          </div>
        )}
        {split && pages.length > 0 && (
          <div className="card p-3 flex items-center flex-wrap gap-3 mb-4 text-sm">
            <label>
              Pages per file{" "}
              <input
                type="number"
                className="w-20 p-2 border rounded-md"
                min="1"
                max={pages.length}
                value={size || ""}
                onChange={(e) => resize(Number(e.target.value))}
              />
            </label>
            <Button
              disabled={
                !Number.isInteger(size) || size < 1 || size > pages.length
              }
              onClick={() => output(pages, size)}
            >
              Save ZIP
            </Button>
          </div>
        )}
        {!pages.length ? (
          <div className="card flex flex-col gap-4 items-center text-center justify-center min-h-80 p-6 border-dashed!">
            <Files size={46} className="text-primary" strokeWidth={1.4} />
            <h2>Drop PDFs here</h2>
            <p className="text-sm max-w-sm">
              Choose one or more files. Your documents stay on this device and
              originals remain untouched.
            </p>
            <Button onClick={() => input.current?.click()}>
              <FilePlus2 />
              Choose PDFs
            </Button>
          </div>
        ) : (
          <>
            <p className="mb-3 text-xs">
              Drag a page to move it. Click to select, or Shift-click for a
              range. Drop more PDFs here to append them.
            </p>
            <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
              {pages.map((p, i) => {
                const source = sources.get(p.source)!;
                return (
                  <div
                    key={p.id}
                    draggable={!busy}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData(
                        "application/x-office-page",
                        String(i),
                      );
                    }}
                    onDragEnd={() => highlight(-1)}
                    onDragOver={(e) => {
                      if (
                        e.dataTransfer.types.includes(
                          "application/x-office-page",
                        )
                      )
                        highlight(i);
                    }}
                    onDrop={(e) => {
                      const from = e.dataTransfer.getData(
                        "application/x-office-page",
                      );
                      if (from && !busy) set(move(history, Number(from), i));
                    }}
                    className={
                      "card relative p-2 " +
                      (over === i
                        ? "ring-4 ring-primary"
                        : indices.has(p.id)
                          ? "ring-2 ring-primary"
                          : "")
                    }
                  >
                    <button
                      className="w-full text-left"
                      aria-label={"Page " + (i + 1) + " of workspace"}
                      aria-pressed={indices.has(p.id)}
                      onClick={(e) => toggle(p, i, e.shiftKey)}
                    >
                      <span className="h-44 flex items-center justify-center bg-black/5 rounded-lg p-2">
                        <Thumbnail source={source} page={p} />
                      </span>
                      <span className="block font-semibold text-sm pt-2 pr-8">
                        Page {i + 1}
                      </span>
                      <span
                        className="block text-xs text-muted truncate pr-7"
                        title={source.name}
                      >
                        {p.number} · {source.name}
                      </span>
                    </button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title={"Preview page " + (i + 1)}
                      className="absolute bottom-2 right-1"
                      onClick={() => {
                        show(p);
                        dialog.current?.showModal();
                      }}
                    >
                      <ZoomIn />
                    </Button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </fieldset>
      <dialog
        ref={confirmation}
        className="m-auto bg-background text-inherit rounded-lg p-6 backdrop:bg-black/60"
      >
        <h2>Clear workspace?</h2>
        <p className="text-sm my-4">
          Close all PDFs and discard the edit history. Your files will stay
          unchanged.
        </p>
        <form method="dialog" className="flex justify-end gap-2">
          <Button variant="outline">Cancel</Button>
          <Button onClick={clear}>Clear workspace</Button>
        </form>
      </dialog>
      <dialog
        className="m-auto bg-background rounded-lg p-4 backdrop:bg-black/60"
        ref={dialog}
        onClose={() => show(undefined)}
      >
        <Button
          className="absolute top-2 right-2"
          size="icon"
          title="Close preview"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </Button>
        {preview && (
          <div className="flex justify-center h-[80vh] max-w-[85vw]">
            <Thumbnail
              source={sources.get(preview.source)!}
              page={preview}
              large
            />
          </div>
        )}
      </dialog>
    </section>
  );
}
