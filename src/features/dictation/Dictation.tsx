import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  AudioLines,
  CheckCircle2,
  FolderOpen,
  FileAudio,
  Mic,
  Pause,
  Play,
  LoaderCircle,
  RefreshCw,
  Square,
} from "lucide-react";
import { Button } from "@/shared/components/ui/button";

import { formatSpeech, commandList } from "./formatting";
import { useDesktop, DesktopControls } from "./DesktopControls";
import { Transcript } from "./Transcript";
import type { Dispatch, SetStateAction } from "react";
const hintsKey = "dictation.savedVocabulary";
function loadHints() {
  try {
    return localStorage.getItem(hintsKey) ?? "";
  } catch {
    return "";
  }
}

type RecordingStatus = {
  level: number;
  elapsed: number;
  processing: boolean;
  autoPaused: boolean;
  paused: boolean;
  preview: string | null;
};
type Status = "paused" | "idle" | "recording" | "processing" | "discarding";
export function Dictation({
  text,
  setText,
}: {
  text: string;
  setText: Dispatch<SetStateAction<string>>;
}) {
  const desktop = isTauri();
  const [devices, setDevices] = useState<string[]>([]);
  const [device, setDevice] = useState("");
  const [language, setLanguage] = useState("mixed");
  const [model, setModel] = useState<"loading" | "ready" | "missing">(
    "loading",
  );
  const [status, setStatus] = useState<Status>("idle");
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [commands, setCommands] = useState(false);
  const [savedHints, setSavedHints] = useState(loadHints);
  const [vocabulary, setVocabulary] = useState(savedHints);
  function saveHints(value: string) {
    try {
      if (value) localStorage.setItem(hintsKey, value);
      else localStorage.removeItem(hintsKey);
      setSavedHints(value);
      setVocabulary(value);
    } catch {
      setError("Could not update vocabulary on this device.");
    }
  }
  const [silenceSeconds, setSilenceSeconds] = useState(0);
  const [preview, setPreview] = useState("");
  const liveText = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const box = liveText.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [preview]);
  const [autoPaused, setAutoPaused] = useState(false);
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [changing, change] = useState(false);
  const [error, setError] = useState("");
  const [modelError, setModelError] = useState("");
  const recording = useRef(false);
  const microphone = useRef(false);
  const busy = status !== "idle";
  const live = status === "recording";
  const capturing = live || status === "paused";

  const system = useDesktop((overlayId?: number) => {
    if (
      !changing &&
      !system.changing &&
      !busy &&
      !recording.current &&
      model === "ready"
    ) {
      void record(false, overlayId);
    } else if (overlayId) {
      void invoke("complete_overlay", { id: overlayId, text: null }).catch(
        () => {},
      );
    }
  });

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
      if (!recording.current) return;
      recording.current = false;
      setStatus("discarding");
      void invoke("control_dictation", { action: "discard" }).catch(() => {});
    }
    function visibility() {
      if (
        !system.active.current &&
        !system.overlayActive.current &&
        document.hidden &&
        recording.current &&
        microphone.current
      ) {
        void invoke("control_dictation", { action: "pause" })
          .then(() => {
            setStatus((old) => (old === "recording" ? "paused" : old));
          })
          .catch(() => {});
      }
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [desktop]);

  async function control(action: "pause" | "resume" | "stop" | "discard") {
    if (!recording.current) return;
    change(true);
    try {
      await invoke("control_dictation", { action });
      if (!recording.current) return;
      if (action === "discard") recording.current = false;
      if (action === "resume") setAutoPaused(false);
      if (action === "stop" || action === "discard") microphone.current = false;
      setStatus(
        (
          {
            pause: "paused",
            resume: "recording",
            stop: "processing",
            discard: "discarding",
          } as const
        )[action],
      );
    } catch (e) {
      if (recording.current) setError(String(e));
    } finally {
      change(false);
    }
  }
  useEffect(() => {
    if (!capturing) return;
    let disposed = false;
    let polling = false;
    const id = setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const result = await invoke<RecordingStatus | null>("recording_status");
        if (!disposed && recording.current && result) {
          setLevel(result.level);
          setElapsed(result.elapsed);
          if (result.processing) {
            microphone.current = false;
            setStatus("processing");
          } else if (result.paused !== undefined) {
            setAutoPaused(result.autoPaused);
            setStatus((old) =>
              old === "paused" || old === "recording"
                ? result.paused
                  ? "paused"
                  : "recording"
                : old,
            );
          }
          if (result.preview)
            setPreview(formatSpeech(result.preview, language, commands));
        }
      } catch {
        if (!disposed) {
          void control("discard");
          setError("Microphone connection interrupted.");
        }
      } finally {
        polling = false;
      }
    }, 100);
    return () => {
      disposed = true;
      clearInterval(id);
    };
  }, [capturing]);

  async function record(fromFile: boolean, overlayId?: number) {
    let completed: string | null = null;
    if (recording.current) return;
    if (system.insert) void system.offer("");
    setPreview("");
    setAutoPaused(false);
    microphone.current = !fromFile;
    setError("");
    setElapsed(0);
    setLevel(0);
    recording.current = true;
    setStatus(fromFile ? "processing" : "recording");
    try {
      const result = await invoke<string | null>("record_dictation", {
        device: device || null,
        settings: {
          ...(overlayId ? { overlayId } : {}),
          language,
          vocabulary: vocabulary.trim(),
          live: previewEnabled,
          silenceSeconds,
          fromFile,
        },
      });
      if (result && recording.current) {
        const formatted = formatSpeech(result, language, commands);
        if (formatted) {
          setText((old) => (old ? old + "\n\n" + formatted : formatted));
          if (overlayId) completed = formatted;
          else if (!fromFile && system.insert) await system.offer(formatted);
        }
      }
    } catch (e) {
      if (recording.current) setError(String(e));
    } finally {
      if (overlayId) {
        try {
          await invoke("complete_overlay", { id: overlayId, text: completed });
        } catch {
          setError("Overlay unavailable. Check your transcript.");
        }
      }
      recording.current = false;
      microphone.current = false;
      setPreview("");
      setAutoPaused(false);
      setStatus("idle");
    }
  }
  return (
    <>
      <h1>Offline dictation</h1>
      <p>
        Dictate or import audio in English, German or both. Each result adds a
        paragraph.
      </p>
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
          <section className="card mt-5 p-4 flex flex-wrap items-center gap-4">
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
          <section className="card mt-4 p-5">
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
                  <option value="mixed">Mixed German/English</option>
                  <option value="auto">Automatic</option>
                  <option value="en">English</option>
                  <option value="de">Deutsch</option>
                </select>
              </label>
            </div>
            {language === "mixed" && (
              <p className="mt-2 text-sm">
                Pause briefly when switching languages. Add hints for German or
                English words used mid-sentence.
              </p>
            )}
            {language === "auto" && (
              <p className="mt-2 text-sm">
                Whisper detects one main language for the final transcript.
              </p>
            )}
            <fieldset
              disabled={busy}
              className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm disabled:opacity-70"
            >
              <label className="flex items-center gap-2">
                <input
                  className="size-4 accent-primary"
                  type="checkbox"
                  checked={previewEnabled}
                  onChange={(e) => setPreviewEnabled(e.target.checked)}
                />
                Live preview
              </label>
              <label className="flex items-center gap-2">
                Pause after silence
                <select
                  className="bg-background rounded-md border border-line p-1.5"
                  value={silenceSeconds}
                  onChange={(e) => setSilenceSeconds(Number(e.target.value))}
                >
                  <option value={0}>Off</option>
                  {[5, 10, 20].map((n) => (
                    <option key={n} value={n}>
                      {n} seconds
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2">
                <input
                  className="size-4 accent-primary"
                  type="checkbox"
                  checked={commands}
                  onChange={(e) => setCommands(e.target.checked)}
                />
                Spoken formatting
              </label>
              {commands && (
                <p className="w-full text-xs">
                  Say these phrases to format text, including in imported audio.{" "}
                  {commandList(language)}
                </p>
              )}
              <label className="w-full flex flex-wrap items-center gap-2">
                Vocabulary hints
                <input
                  className="flex-1 min-w-44 bg-background border border-line rounded-md p-2"
                  maxLength={120}
                  value={vocabulary}
                  onChange={(e) => setVocabulary(e.target.value)}
                  placeholder="Names and terms, separated by commas"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <div className="flex flex-wrap gap-2 items-center">
                <Button
                  variant="outline"
                  disabled={
                    !vocabulary.trim() || vocabulary.trim() === savedHints
                  }
                  onClick={() => saveHints(vocabulary.trim())}
                >
                  Save hints locally
                </Button>
                {savedHints && (
                  <Button variant="outline" onClick={() => saveHints("")}>
                    Forget saved hints
                  </Button>
                )}
                <span className="text-xs" role="status">
                  {savedHints && savedHints === vocabulary.trim()
                    ? "Hints saved on this device."
                    : "Unsaved hints clear when you leave dictation."}
                </span>
              </div>
            </fieldset>
            {!devices.length && (
              <p className="text-sm mt-3">
                No named inputs found. Check microphone permissions or try the
                system default.
              </p>
            )}
            <div
              className="my-4 flex justify-between text-sm font-medium"
              aria-live="polite"
            >
              <span className={live ? "text-red-600" : ""}>
                {
                  {
                    recording: "● Recording",
                    paused: autoPaused ? "Paused after silence" : "Paused",
                    processing: "Transcribing on this device…",
                    discarding: "Discarding…",
                    idle: "Input level",
                  }[status]
                }
              </span>
              <span className="tabular-nums">
                {[Math.floor(elapsed / 60), elapsed % 60]
                  .map((n) => String(n).padStart(2, "0"))
                  .join(":")}{" "}
                / 30:00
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
            <div className="flex flex-wrap gap-2 justify-center mt-5">
              {capturing && (
                <>
                  <Button
                    disabled={changing}
                    variant="outline"
                    onClick={() => control(live ? "pause" : "resume")}
                  >
                    {live ? (
                      <>
                        <Pause />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play />
                        Resume
                      </>
                    )}
                  </Button>
                  <Button disabled={changing} onClick={() => control("stop")}>
                    <Square />
                    Stop and transcribe
                  </Button>
                </>
              )}
              {status === "processing" && (
                <span className="flex items-center gap-2 text-sm">
                  <LoaderCircle className="animate-spin" size={16} />
                  Processing audio
                </span>
              )}
              {(capturing || status === "processing") && (
                <Button
                  disabled={changing}
                  variant="ghost"
                  onClick={() => control("discard")}
                >
                  Discard
                </Button>
              )}
              {!busy && (
                <>
                  <Button
                    disabled={model !== "ready"}
                    onClick={() => record(false)}
                  >
                    <Mic />
                    Start recording
                  </Button>
                  <Button
                    disabled={model !== "ready"}
                    variant="outline"
                    onClick={() => record(true)}
                  >
                    <FileAudio />
                    Transcribe file
                  </Button>
                </>
              )}
            </div>
            <p className="mt-3 text-xs text-center">
              Up to 30 minutes per recording or file. WAV, MP3, FLAC, Ogg Vorbis
              and M4A (AAC). Leaving this tool cancels active recordings and
              transcription.
            </p>
            {previewEnabled && (capturing || preview) && (
              <div className="mt-4 border-t border-line pt-4">
                <div className="text-sm font-semibold">Live preview</div>
                <p
                  ref={liveText}
                  className="text-sm mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words"
                  aria-live="polite"
                >
                  {preview ||
                    "Speak for a few seconds. The final transcript may differ."}
                </p>
              </div>
            )}
            {error && (
              <p role="alert" className="mt-4 text-sm">
                {error}
              </p>
            )}
          </section>
          {model === "ready" && <DesktopControls system={system} busy={busy} />}
          <Transcript
            text={text}
            update={(value) => {
              if (system.insert) void system.offer("");
              setText(value);
            }}
          />
        </>
      )}
    </>
  );
}
