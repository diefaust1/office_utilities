import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { PanelBottomClose, PanelsTopLeft } from "lucide-react";
import { Button } from "@/shared/components/ui/button";

export function useDesktop(start: (overlayId?: number) => void) {
  const [enabled, setEnabled] = useState(false);
  const [supported, setSupported] = useState(false);
  const offered = useRef(false);
  const [insert, setInsert] = useState(false);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const overlayActive = useRef(false);
  const [overlay, setOverlay] = useState(false);
  const removeOverlay = useRef<(() => void) | null>(null);
  const overlayRequest = useEffectEvent((id: number) => {
    if (!overlayActive.current) return;
    if (id) start(id);
    else {
      overlayActive.current = false;
      setOverlay(false);
    }
  });
  async function toggleOverlay() {
    setChanging(true);
    setError("");
    try {
      if (!removeOverlay.current) {
        const remove = await listen<number>(
          "overlay-request",
          (e) => overlayRequest(e.payload),
          { target: "main" },
        );
        if (!mounted.current) {
          remove();
          return;
        }
        removeOverlay.current = remove;
      }
      const next = !overlayActive.current;
      await invoke("set_overlay", { active: next });
      if (!mounted.current) {
        await invoke("set_overlay", { active: false });
        return;
      }
      overlayActive.current = next;
      setOverlay(next);
    } catch (e) {
      setError(String(e));
    } finally {
      setChanging(false);
    }
  }
  const handle = useEffectEvent(() => {
    if (active.current) start();
  });
  const unlisten = useRef<(() => void) | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      unlisten.current?.();
      removeOverlay.current?.();
      if (overlayActive.current)
        void invoke("set_overlay", { active: false }).catch(() => {});
      overlayActive.current = false;
      if (active.current)
        void invoke("configure_desktop", {
          active: false,
          insert: false,
        }).catch(() => {});
      active.current = false;
    };
  }, []);
  async function configure(enable: boolean, insertion: boolean) {
    setChanging(true);
    setError("");
    try {
      if (enable && !unlisten.current) {
        const remove = await listen("desktop-start", () => handle(), {
          target: "main",
        });
        if (!mounted.current) {
          remove();
          return;
        }
        unlisten.current = remove;
      }
      setSupported(
        await invoke<boolean>("configure_desktop", {
          active: enable,
          insert: insertion,
        }),
      );
      if (!insertion) offered.current = false;
      if (!mounted.current) {
        await invoke("configure_desktop", { active: false, insert: false });
        return;
      }
      active.current = enable;
      setEnabled(enable);
      setInsert(insertion);
    } catch (e) {
      setError(String(e));
    } finally {
      setChanging(false);
    }
  }
  async function offer(text: string) {
    if (!active.current || !insert || (!text && !offered.current)) return;
    offered.current = !!text;
    try {
      await invoke("offer_insertion", { text });
    } catch (e) {
      setError(String(e));
    }
  }
  return {
    enabled,
    overlay,
    overlayActive,
    toggleOverlay,
    supported,
    active,
    insert,
    changing,
    error,
    configure,
    offer,
    setError,
  };
}

export function DesktopControls({
  system,
  busy,
}: {
  system: ReturnType<typeof useDesktop>;
  busy: boolean;
}) {
  return (
    <>
      {navigator.platform.startsWith("Win") && (
        <section className="card mt-4 p-4 text-sm">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <h2 className="flex items-center gap-2 font-semibold">
              <PanelsTopLeft size={18} />
              Active Overlay
            </h2>
            <Button
              size="sm"
              variant={system.overlay ? "outline" : "default"}
              disabled={busy || system.changing}
              onClick={system.toggleOverlay}
            >
              {system.overlay ? "Deactivate overlay" : "Activate overlay"}
            </Button>
          </div>
          <p className="mt-2 text-xs leading-relaxed">
            Select a text field in another app, then click Dictate on the
            floating bar. Click Stop to transcribe. The overlay types into the
            same supported field and always keeps a copy in Transcript.
          </p>
          <p className="mt-1 text-xs leading-relaxed">
            Recording continues while minimized. Leave dictation to turn off the
            overlay.
          </p>
        </section>
      )}
      <section className="card mt-4 p-4 text-sm">
        <div className="flex gap-3 items-center justify-between flex-wrap">
          <label className="flex gap-2 items-center font-semibold">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={system.enabled}
              disabled={busy || system.changing}
              onChange={(e) => system.configure(e.target.checked, false)}
            />
            Desktop dictation
          </label>
          {(system.enabled || system.overlay) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                invoke("hide_to_tray").catch((e) => system.setError(String(e)))
              }
            >
              <PanelBottomClose />
              Hide to tray
            </Button>
          )}
        </div>
        <p className="mt-2 text-xs">
          Use <strong>Ctrl+Alt+D</strong> to start or stop from another app.
          When enabled, recording continues while hidden. Leaving Dictation
          disables the shortcuts.
        </p>
        {system.enabled && system.supported && (
          <>
            <label className="mt-3 flex gap-2 items-center font-medium">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={system.insert}
                disabled={busy || system.changing}
                onChange={(e) => system.configure(true, e.target.checked)}
              />
              Allow insertion into other apps
            </label>
            <p className="mt-1 text-xs">
              After recording, focus a text field and press{" "}
              <strong>Ctrl+Alt+I</strong> within 60 seconds to type the latest
              result once. Line breaks become spaces. Editing the draft cancels
              insertion.
            </p>
          </>
        )}
        {system.error && (
          <p role="alert" className="mt-2">
            {system.error}
          </p>
        )}
      </section>
    </>
  );
}
