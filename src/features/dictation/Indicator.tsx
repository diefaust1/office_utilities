import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import {
  Mic,
  Pause,
  AudioLines,
  GripVertical,
  Square,
  X,
  LoaderCircle,
} from "lucide-react";

type Reading = [string, number, boolean];
export function Indicator() {
  const [reading, set] = useState<Reading | null>(null);
  useEffect(() => {
    let closed = false;
    let timer: number;
    async function refresh() {
      try {
        const value = await invoke<Reading | null>("indicator_status");
        if (!closed) set(value);
      } catch {
        if (!closed) set(["Connection lost", 0, false]);
      } finally {
        if (!closed)
          timer = window.setTimeout(refresh, document.hidden ? 600 : 200);
      }
    }
    void refresh();
    return () => {
      closed = true;
      window.clearTimeout(timer);
    };
  }, []);
  const [status, seconds, overlay] = reading ?? ["Office Utilities", 0, false];
  const [error, setError] = useState("");
  async function action(action: string) {
    setError("");
    try {
      await invoke("overlay_action", { action });
    } catch (e) {
      setError(String(e));
    }
  }
  useEffect(() => {
    setError("");
  }, [status, overlay]);
  const recording = status === "Recording";
  const paused = status === "Paused";
  if (overlay) {
    const capturing = recording || paused;
    const processing = [
      "Transcribing",
      "Stopping",
      "Starting",
      "Finishing",
    ].includes(status);
    const Icon = processing ? LoaderCircle : capturing ? Square : Mic;
    const time = [Math.floor(seconds / 60), seconds % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
    return (
      <div
        className="flex items-center h-screen bg-[#142e2a] px-2 gap-2 text-white select-none"
        onContextMenu={(e) => e.preventDefault()}
      >
        <div
          title="Drag to move"
          className="cursor-grab text-[#add5c9] p-1"
          onMouseDown={(e) => {
            if (e.button === 0) {
              e.preventDefault();
              void action("drag");
            }
          }}
        >
          <GripVertical size={18} />
        </div>
        <button
          className={
            "flex-1 rounded-lg flex justify-center items-center gap-2 h-10 text-sm font-semibold disabled:cursor-wait " +
            (capturing
              ? "bg-red-700 hover:bg-red-600"
              : "bg-teal-700 hover:bg-teal-600")
          }
          disabled={processing}
          onClick={() => action(capturing ? "stop" : "start")}
        >
          <Icon size={16} className={processing ? "animate-spin" : ""} />
          <span>{processing ? status : capturing ? "Stop" : "Dictate"}</span>
          {capturing && (
            <span className="tabular-nums text-xs">
              {paused ? "Paused" : time}
            </span>
          )}
        </button>
        <div
          role="status"
          className="text-center text-[11px] leading-tight w-20 text-[#c5eadd]"
        >
          {error || (processing ? "Please wait" : status)}
        </div>
        <button
          title="Close overlay"
          aria-label="Close overlay"
          className="rounded-md p-1.5 hover:bg-white/10 disabled:opacity-30 disabled:cursor-default"
          disabled={capturing || processing}
          onClick={() => action("close")}
        >
          <X size={16} />
        </button>
      </div>
    );
  }
  const Icon = recording ? Mic : paused ? Pause : AudioLines;
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-3 bg-[#142e2a] text-white h-screen px-3 text-sm font-medium"
    >
      <span
        className={
          "rounded-full p-2 " +
          (recording ? "bg-red-600" : paused ? "bg-amber-700" : "bg-teal-700")
        }
      >
        <Icon size={18} />
      </span>
      <span>{status}</span>
      {(recording || paused) && (
        <span className="tabular-nums text-[#b5e9d9]">
          {[Math.floor(seconds / 60), seconds % 60]
            .map((n) => String(n).padStart(2, "0"))
            .join(":")}
        </span>
      )}
    </div>
  );
}
