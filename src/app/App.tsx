import { listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import {
  useLocation,
  useNavigate,
  Link,
  NavLink,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  LayoutGrid,
  Settings,
  ShieldCheck,
  Monitor,
  Sun,
  Moon,
  type LucideIcon,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
const PdfWorkspace = lazy(() => import("../features/pdf/PdfWorkspace"));
import { Dictation } from "@/features/dictation/Dictation";
import logo from "../app-icon.svg";
import { Button } from "@/shared/components/ui/button";
import { tools, type Tool } from "./toolRegistry";
import { Artwork } from "@/features/dashboard/Artwork";
import { themes, useTheme } from "@/features/settings/theme";

function NavItem({
  to,
  icon: Icon,
  label,
}: {
  to: string;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <NavLink end to={to} className="nav">
      <Icon size={18} />
      {label}
    </NavLink>
  );
}
function Dashboard() {
  return (
    <>
      <h1>Dashboard</h1>
      <p>Your office tools, all on this device.</p>
      <h2 className="mt-10 mb-4">Tools</h2>
      <div className="grid min-[940px]:grid-cols-2 gap-5">
        {tools.map((tool) => (
          <Link
            className="card group flex flex-col overflow-hidden transition hover:-translate-y-1 hover:shadow-md"
            key={tool.path}
            to={tool.path}
          >
            <div
              className={
                tool.path === "/dictation"
                  ? "bg-[#dfe8ff]"
                  : tool.path === "/pdf"
                    ? "bg-[#ffe4d5]"
                    : "bg-[#d6efe6]"
              }
            >
              {tool.path === "/dictation" ? (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 320 150"
                  className="h-40 w-full"
                >
                  <ellipse
                    cx="160"
                    cy="132"
                    rx="60"
                    ry="6"
                    fill="#192d31"
                    opacity=".1"
                  />
                  <g
                    stroke="#253d40"
                    strokeWidth="3"
                    strokeLinecap="round"
                    fill="none"
                  >
                    <path d="M124 66a36 36 0 0 0 72 0m-36 36v24m-22 0h44" />
                    <rect
                      x="136"
                      y="15"
                      rx="24"
                      width="48"
                      height="75"
                      fill="#fffdf5"
                    />
                    <path d="M137 38h12m-12 10h12m-12 10h12m22-20h12m-12 10h12m-12 10h12" />
                    <circle cx="160" cy="74" r="5" fill="#eb885f" />
                    {[10, 28, 54, 24, 12].map((h, i) => (
                      <path
                        key={i}
                        stroke="#4967b5"
                        strokeWidth="5"
                        d={`M${57 + i * 12} ${64 - h / 2}v${h} M${215 + i * 12} ${64 - h / 2}v${h}`}
                      />
                    ))}
                  </g>
                </svg>
              ) : (
                <Artwork pdf={tool.path === "/pdf"} />
              )}
            </div>
            <div className="flex flex-1 flex-col p-6">
              <h2>{tool.name}</h2>
              <p className="mt-2 mb-6 text-sm">{tool.description}</p>
              <span className="mt-auto flex items-center gap-2 text-sm font-semibold text-primary">
                {tool.path === "/dictation"
                  ? "Open dictation"
                  : tool.path === "/pdf"
                    ? "Open workspace"
                    : "View plans"}{" "}
                <ArrowRight size={16} />
              </span>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
function Plans({ tool }: { tool: Tool }) {
  return (
    <>
      <Button variant="ghost" className="mb-6" asChild>
        <Link to="/">
          <ArrowLeft />
          Dashboard
        </Link>
      </Button>
      <h1>{tool.name}</h1>
      <p>Planned for phase {tool.phase}. This tool isn't available yet.</p>
      <section className="card mt-8 p-6">
        <h2>Planned features</h2>
        <ul className="mt-4 list-disc space-y-3 pl-5 marker:text-primary">
          {tool.features.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
      </section>
    </>
  );
}
const icons = { system: Monitor, light: Sun, dark: Moon };
export function App() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!isTauri()) return;
    const unsub = listen("open-dictation", () => navigate("/dictation"), {
      target: "main",
    }).catch(() => undefined);
    return () => {
      void unsub.then((remove) => remove?.());
    };
  }, [navigate]);
  const active = useLocation().pathname === "/pdf";
  const [draft, setDraft] = useState("");
  const [visited, visit] = useState(active);
  useEffect(() => {
    if (active) visit(true);
  }, [active]);
  const { theme, busy, error, save } = useTheme();
  return (
    <div className="shell">
      <aside>
        <div className="flex items-center gap-2 px-2 mb-10 font-bold tracking-tight text-lg">
          <img alt="" width="34" src={logo} />
          Office Utilities
        </div>
        <nav aria-label="Workspace">
          <NavItem to="/" label="Dashboard" icon={LayoutGrid} />
          <div className="mt-8 mb-2 px-3 text-xs font-semibold tracking-widest uppercase text-muted">
            Tools
          </div>
          {tools.map((t) => (
            <NavItem key={t.path} to={t.path} label={t.name} icon={t.icon} />
          ))}
        </nav>
        <div className="mt-auto pt-8">
          <NavItem to="/settings" label="Settings" icon={Settings} />
          <div className="mt-4 border-t border-line pt-5 px-3 flex items-center gap-2 text-xs font-medium text-primary">
            <ShieldCheck size={17} />
            Local processing
          </div>
        </div>
      </aside>
      <main className={active ? "pdf-main" : ""}>
        {error && (
          <p role="alert" className="mb-4">
            {error}
          </p>
        )}
        <Suspense fallback={<p>Loading workspace…</p>}>
          <div hidden={!active}>{(visited || active) && <PdfWorkspace />}</div>
          <Routes>
            <Route path="/pdf" element={<></>} />
            <Route path="/" element={<Dashboard />} />
            <Route
              path="/dictation"
              element={<Dictation text={draft} setText={setDraft} />}
            />
            {tools
              .filter((t) => t.path === "/cover-sheets")
              .map((t) => (
                <Route
                  key={t.path}
                  path={t.path}
                  element={<Plans tool={t} />}
                />
              ))}
            <Route
              path="/settings"
              element={
                <>
                  <h1>Settings</h1>
                  <p>Preferences are saved on this device.</p>
                  <section className="card mt-8 p-6">
                    <h2>Appearance</h2>
                    <p className="mt-2 text-sm">
                      Choose a theme or follow your system settings.
                    </p>
                    <div
                      role="group"
                      aria-label="Theme"
                      className="flex flex-wrap gap-3 mt-5"
                    >
                      {themes.map((t) => {
                        const Icon = icons[t];
                        return (
                          <Button
                            key={t}
                            variant={theme === t ? "default" : "outline"}
                            className="capitalize"
                            aria-pressed={theme === t}
                            disabled={busy}
                            onClick={() => save(t)}
                          >
                            <Icon />
                            {t}
                          </Button>
                        );
                      })}
                    </div>
                  </section>
                  <section className="mt-8">
                    <h2>Privacy</h2>
                    <p className="text-sm mt-2">
                      Your theme and imported Whisper model stay on this device.
                      This app has no accounts, analytics or document history.
                    </p>
                  </section>
                </>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}
