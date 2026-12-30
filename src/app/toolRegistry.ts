import { Files, ClipboardList, Mic } from "lucide-react";
export const tools = [
  {
    path: "/pdf",
    name: "PDF workspace",
    icon: Files,
    phase: 2,
    description:
      "Combine documents, rearrange pages and split PDFs into separate files.",
    features: [
      "Preview pages and drag them into order",
      "Rotate, remove or extract pages",
      "Export a new PDF and keep the originals",
    ],
  },
  {
    path: "/dictation",
    name: "Offline dictation",
    icon: Mic,
    phase: 3,
    description:
      "Dictate in German, English or both, edit your transcript and export it as text or Markdown.",
    features: [],
  },
  {
    path: "/cover-sheets",
    name: "Test cover sheets",
    icon: ClipboardList,
    phase: 4,
    description:
      "Create printable title sheets with test details, instructions and grading tables.",
    features: [
      "Choose a reusable template",
      "Enter class details and points per exercise",
      "Preview and export a printable cover sheet",
    ],
  },
];
export type Tool = (typeof tools)[number];
