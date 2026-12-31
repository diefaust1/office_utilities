import { Help } from "./Help";
import { useEffect, useRef, useState } from "react";
import { Copy, Download, Trash2 } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "@/shared/components/ui/button";

export function Transcript({
  text,
  update,
}: {
  text: string;
  update: (value: string) => void;
}) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const [format, setFormat] = useState("txt");
  const [saving, setSaving] = useState(false);
  const [message, report] = useState("");
  const [confirm, ask] = useState(false);
  const words = text.match(/\S+/g)?.length ?? 0;

  useEffect(() => {
    ask(false);
    report("");
  }, [text]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      report("Copied to clipboard.");
    } catch {
      editor.current?.select();
      report(
        "Clipboard unavailable. Use your keyboard shortcut to copy the selected text.",
      );
    }
  }
  async function save() {
    setSaving(true);
    report("");
    try {
      const saved = await invoke<boolean>("save_transcript", { text, format });
      report(saved ? "Transcript saved." : "Export cancelled.");
    } catch (e) {
      report(String(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="card mt-5 p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-1">
          <h2>
            <label htmlFor="transcript">Transcript</label>
          </h2>
          <Help topic="the transcript">
            Edit your draft here or type your own notes. Drafts stay in memory
            until cleared or the app closes. Your system clipboard may keep or
            sync copied text.
          </Help>
        </div>
        <span className="text-sm text-muted">
          {words} {words === 1 ? "word" : "words"}
        </span>
      </div>
      <textarea
        id="transcript"
        ref={editor}
        spellCheck={false}
        autoCorrect="off"
        autoComplete="off"
        value={text}
        onChange={(e) => {
          update(e.target.value);
        }}
        className="block w-full min-h-40 resize-y border border-line rounded-lg bg-background p-3 leading-relaxed focus:outline-primary"
        placeholder="Your transcript…"
      />
      <div className="mt-4 flex flex-wrap gap-2 items-center">
        {confirm ? (
          <>
            <span className="text-sm">Clear this draft?</span>
            <Button variant="outline" onClick={() => ask(false)}>
              Keep
            </Button>
            <Button
              onClick={() => {
                update("");
                ask(false);
                report("");
              }}
            >
              Clear draft
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="ghost"
              disabled={!text || saving}
              onClick={() => ask(true)}
            >
              <Trash2 />
              Clear
            </Button>
            <Button
              className="ml-auto"
              variant="outline"
              disabled={!words}
              onClick={copy}
            >
              <Copy />
              Copy
            </Button>
            <select
              aria-label="Export format"
              value={format}
              disabled={saving}
              onChange={(e) => setFormat(e.target.value)}
              className="border border-line rounded-md bg-background p-2 text-sm"
            >
              <option value="txt">TXT</option>
              <option value="md">Markdown</option>
            </select>
            <Button disabled={!words || saving} onClick={save}>
              <Download />
              Export
            </Button>
          </>
        )}
      </div>
      {message && (
        <p role="status" className="text-sm mt-2">
          {message}
        </p>
      )}
    </section>
  );
}
