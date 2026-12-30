import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Mic, Pause, AudioLines } from "lucide-react";

type Reading = [string, number];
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
        if (!closed) set(["Connection lost", 0]);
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
  const [status, seconds] = reading ?? ["Office Utilities", 0];
  const recording = status === "Recording";
  const paused = status === "Paused";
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
