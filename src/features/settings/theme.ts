import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

export const themes = ["system", "light", "dark"] as const;
type Theme = (typeof themes)[number];
const key = "office-utilities.theme";

// The Vite browser preview has no desktop IPC bridge.
async function readTheme(): Promise<Theme> {
  if (isTauri()) return invoke<Theme>("get_theme");
  const saved = localStorage.getItem(key);
  return themes.find((t) => t === saved) ?? "system";
}

export function useTheme() {
  const [theme, update] = useState<Theme>("system");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    readTheme()
      .then(update)
      .catch(() => setError("Could not read your saved appearance."))
      .finally(() => setBusy(false));
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  async function save(next: Theme) {
    setBusy(true);
    setError("");
    try {
      if (isTauri()) await invoke("set_theme", { theme: next });
      else localStorage.setItem(key, next);
      update(next);
    } catch {
      setError("Could not save your appearance. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return { theme, busy, error, save };
}
