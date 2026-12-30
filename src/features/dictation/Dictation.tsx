import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  AudioLines,
  CheckCircle2,
  FolderOpen,
  Mic,
  RefreshCw,
  Square,
} from "lucide-react";
import { Button } from "@/shared/components/ui/button";

type Status = "idle" | "recording" | "processing" | "discarding";
export function Dictation() {
  const desktop = isTauri();
  const [devices, setDevices] = useState<string[]>([]);
  const [device, setDevice] = useState("");
  const [language, setLanguage] = useState("en");
  const [model, setModel] = useState<"loading" | "ready" | "missing">(
    "loading",
  );
  const [status, setStatus] = useState<Status>("idle");
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [modelError, setModelError] = useState("");
  const recording = useRef(false);
  const busy = status !== "idle";
  const live = status === "recording";

  async function refresh() {
    setError("");
    try {
      const names = await invoke<string[]>("microphones");
      setDevices([...new Set(names)]);
      setDevice((old) => (names.includes(old) ? old : ""));
    } catch (e) {
      setError(String(e));
    }
  }
  async function prepare(pick: boolean) {
    setModel("loading");
    setModelError("");
    try {
      setModel(
        (await invoke<boolean>("prepare_model", { pick }))
          ? "ready"
          : "missing",
      );
    } catch (e) {
      setModel("missing");
      setModelError(String(e));
    }
  }
  useEffect(() => {
    if (!desktop) return;
    void refresh();
    void prepare(false);
    function leave() {
      if (recording.current) {
        recording.current = false;
        setStatus("discarding");
        void invoke("stop_test", { discard: true }).catch(() => {});
      }
    }
    function visibility() {
      if (document.hidden) leave();
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [desktop]);

  async function stop(discard: boolean) {
    if (!recording.current) return;
    recording.current = false;
    setStatus(discard ? "discarding" : "processing");
    try {
      await invoke("stop_test", { discard });
    } catch {
      setError(
        "Could not reach the microphone. Capture will stop automatically.",
      );
    }
  }
  useEffect(() => {
    if (!live) return;
    const start = performance.now();
    let polling = false;
    const id = setInterval(async () => {
      const seconds = Math.floor((performance.now() - start) / 1000);
      setElapsed(seconds);
      if (seconds >= 30) {
        void stop(false);
        return;
      }
      if (polling) return;
      polling = true;
      try {
        setLevel(await invoke<number>("mic_level"));
      } catch {
        void stop(true);
        setError("Microphone connection interrupted.");
      } finally {
        polling = false;
      }
    }, 80);
    return () => clearInterval(id);
  }, [live]);
  async function record() {
    setError("");
    setText("");
    setElapsed(0);
    setLevel(0);
    recording.current = true;
    setStatus("recording");
    try {
      const result = await invoke<string | null>("record_test", {
        device: device || null,
        language,
      });
      setText(result ?? "");
    } catch (e) {
      setError(String(e));
    } finally {
      recording.current = false;
      setStatus("idle");
    }
  }
  return (
    <>
      <h1>Offline dictation</h1>
      <p>Check your microphone and try a short phrase in English or German.</p>
      {!desktop ? (
        <section className="card mt-8 p-6">
          <h2>Desktop app required</h2>
          <p>
            Open Office Utilities on your computer to use the microphone and the
            local Whisper model.
          </p>
        </section>
      ) : (
        <>
          <section className="card mt-7 p-5 flex flex-wrap items-center gap-4">
            <div className="rounded-xl bg-accent p-3 text-primary">
              <AudioLines />
            </div>
            <div className="flex-1 min-w-44">
              <h2>Whisper Small</h2>
              <p className="text-sm">Multilingual · 465 MiB · whisper.cpp</p>
            </div>
            <span
              role="status"
              className="flex gap-2 text-sm text-primary items-center"
            >
              {model === "ready" ? (
                <>
                  <CheckCircle2 size={17} />
                  Ready offline
                </>
              ) : model === "loading" ? (
                "Verifying and loading…"
              ) : (
                "Model required"
              )}
            </span>
            {model === "missing" && (
              <>
                <p className="text-sm w-full">
                  Import the original multilingual ggml-small.bin from this
                  computer or a USB drive. The app verifies the file and keeps a
                  local copy.
                </p>
                {modelError && (
                  <p role="alert" className="text-sm">
                    {modelError}
                  </p>
                )}
                <Button onClick={() => prepare(true)}>
                  <FolderOpen />
                  Import model
                </Button>
              </>
            )}
          </section>
          <section className="card mt-5 p-6">
            <div className="flex flex-wrap gap-4 items-end">
              <label className="flex-1 min-w-40 text-sm font-medium">
                Microphone
                <select
                  disabled={busy}
                  className="mt-2 block w-full bg-background rounded-md border border-line p-2"
                  value={device}
                  onChange={(e) => setDevice(e.target.value)}
                >
                  <option value="">System default</option>
                  {devices.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
              <Button
                disabled={busy}
                variant="outline"
                size="icon"
                aria-label="Refresh microphones"
                onClick={refresh}
              >
                <RefreshCw />
              </Button>
              <label className="text-sm font-medium">
                Language
                <select
                  disabled={busy}
                  className="mt-2 block bg-background rounded-md border border-line p-2"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  <option value="en">English</option>
                  <option value="de">Deutsch</option>
                </select>
              </label>
            </div>
            {!devices.length && (
              <p className="text-sm mt-3">
                No named inputs found. Check microphone permissions or try the
                system default.
              </p>
            )}
            <div
              className="my-7 flex justify-between text-sm font-medium"
              aria-live="polite"
            >
              <span className={live ? "text-red-600" : ""}>
                {live
                  ? "● Recording"
                  : status === "processing"
                    ? "Recognizing speech locally…"
                    : status === "discarding"
                      ? "Discarding…"
                      : "Input level"}
              </span>
              <span className="tabular-nums">
                {live
                  ? "00:" + String(elapsed).padStart(2, "0")
                  : "30 seconds max"}
              </span>
            </div>
            <div
              role="meter"
              aria-label="Microphone input"
              aria-valuenow={live ? level : 0}
              aria-valuemin={0}
              aria-valuemax={100}
              className="flex gap-1"
            >
              {Array.from({ length: 40 }, (_, i) => (
                <span
                  key={i}
                  className={
                    "h-7 flex-1 rounded-sm " +
                    (live && i * 2.5 < level
                      ? i > 35
                        ? "bg-orange-500"
                        : "bg-primary"
                      : "bg-line")
                  }
                />
              ))}
            </div>
            <div className="flex gap-3 justify-center mt-8">
              {live ? (
                <>
                  <Button onClick={() => stop(false)}>
                    <Square />
                    Stop and check
                  </Button>
                  <Button variant="outline" onClick={() => stop(true)}>
                    Discard
                  </Button>
                </>
              ) : (
                <Button disabled={busy || model !== "ready"} onClick={record}>
                  <Mic />
                  Start microphone test
                </Button>
              )}
            </div>
            <p className="mt-4 text-xs text-center">
              Audio stays in memory during the test. Leaving this tool stops
              recording. No audio or text history is saved.
            </p>
            {error && (
              <p role="alert" className="mt-4 text-sm">
                {error}
              </p>
            )}
          </section>
          {text && (
            <section className="card p-5 mt-5">
              <div className="flex justify-between items-center">
                <h2>Recognized speech</h2>
                <Button variant="ghost" onClick={() => setText("")}>
                  Clear
                </Button>
              </div>
              <p className="mt-2 break-words" aria-live="polite">
                {text}
              </p>
            </section>
          )}
        </>
      )}
    </>
  );
}
