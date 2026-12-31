# Office Utilities roadmap

**Current milestone — Phase 3.6 implemented on `dev`.** The Windows Active Overlay can type into a supported field and keeps a copy in the current transcript.

**Next step** — Check physical microphone behavior and compatibility with browser editors and chat fields on Windows. Phase 4 covers test cover sheets.

## Phase 1 · Foundation

- [x] Set up Tauri 2, React, TypeScript, Vite and a Rust workspace.
- [x] Add Tailwind CSS, shadcn/ui, bundled Inter fonts and local icons.
- [x] Build the sidebar, dashboard and shared tool registry.
- [x] Add light, dark and system themes with local preferences.
- [x] Restrict web content and network connections in the production webview. Keep preference access behind typed Rust commands.
- [x] Add Vitest, Rust tests and a Windows GitHub Actions workflow.

Local checks passed on Windows for the frontend tests, TypeScript build, Rust tests and a Tauri debug executable with embedded assets. Desktop IPC is mocked in frontend tests. The installer and disconnected runtime checks below remain open.

## Phase 2 · PDF workspace

- [x] Select or drop local PDF files and preview pages using bundled PDF.js.
- [x] Track ordered page references, selections, undo and redo in memory.
- [x] Rearrange, rotate, duplicate, extract and remove pages.
- [x] Bundle qpdf for merging and splitting. Test forms, bookmarks and protected PDFs.
- [x] Export new files without overwriting originals. Handle cancellation and clean up temporary files.
- [x] Verify synthetic document workflows in Edge with requests outside the local preview server blocked.

PDF.js and qpdf WebAssembly run locally. A short-lived worker prepares each export in memory. Split output is a ZIP of PDFs. Rust opens the native Save dialog and creates a new file exclusively.

The Windows debug executable builds. Edge tests reopen exported documents and check page sizes, rotations and split boundaries. They cover form and password rejection and bookmark warnings. Rust tests verify that existing files survive name collisions. The browser tests use downloads, so native dialog behavior and fully disconnected desktop operation still need manual verification.

## Phase 3 · Offline dictation

### 3.1 · Foundation

- [x] List and select microphones, capture audio and display input levels.
- [x] Integrate whisper.cpp locally and convert audio to 16 kHz mono.
- [x] Verify and import the multilingual Small model from a local file.
- [x] Select English or German and check recognition with a short recording.

Synthetic speech tests passed in both languages on Windows with the real model. UI tests mock the desktop bridge. Physical microphone capture, device switching and the native import dialog still need hands-on verification.

### 3.2 · Transcription

- [x] Record up to 30 minutes of speech per take, with pause, resume, stop and discard.
- [x] Append to a session draft, edit it, copy to the clipboard and export TXT or Markdown.
- [x] Wipe the app-owned recording buffer on drop, including cancellation and error paths.

Local Whisper Small recognized synthetic English speech beyond the old 30-second limit and a German phrase. Tests also exercised the inference cancellation callback, resampling, automatic stopping with a reduced buffer limit, audio cleanup and editor controls. Physical audio capture and native dialogs have not been tested end to end.

### 3.3 · Advanced transcription

- [x] Show provisional text during recording and transcribe the whole take on stop.
- [x] Detect quiet input and optionally pause after 5, 10 or 20 seconds.
- [x] Transcribe local WAV, MP3, FLAC, Ogg Vorbis and M4A (AAC) files up to 30 minutes.
- [x] Pass vocabulary hints to Whisper for the current session.
- [x] Recognize English and German formatting phrases when enabled.

Synthetic audio checks exercised all five formats and the preview worker with the local Small model. Automated tests cover the silence threshold, manual resume, formatting rules and draft isolation. Live preview speed depends on CPU performance.

### 3.4 · System integration

- [x] Add a system tray menu with window and dictation controls.
- [x] Register Ctrl+Alt+D while desktop dictation is enabled.
- [x] Show a floating recording, pause and processing indicator without transcript content.
- [x] Add opt-in Windows insertion of the latest microphone result via Ctrl+Alt+I. Expire the offer after 60 seconds or one attempt.

Windows shortcut registration was checked in the compiled application. Automated tests cover native recording controls, shortcut conflicts, session cleanup, insertion expiry and Unicode event generation. End-to-end recording and insertion into external applications, along with macOS and Linux runtime behavior, remain unverified.

### 3.5 · Mixed German/English dictation

- [x] Reassess German and English at pauses in Mixed mode, with bilingual prompts and translation disabled.
- [x] Offer Automatic, English and Deutsch for previews, recordings and files.
- [x] Support both sets of spoken commands in Mixed and Automatic.
- [x] Let users explicitly save or forget vocabulary hints on this device.

Synthetic speech tests covered switching languages after a pause and using German nouns in an English sentence. Individual terms were more accurate with vocabulary hints. Real microphone accuracy still needs checking.

### 3.6 · Active Overlay on Windows

- [x] Add an optional draggable, always-on-top bar with Dictate, Stop, processing status and close controls.
- [x] Reuse microphone settings, local Whisper Small and spoken formatting while the editor is minimized.
- [x] Append each completed paragraph to the current draft before attempting automatic insertion.
- [x] Recheck the original editable field and use the draft if focus changes or the target is unsupported.

A Windows smoke test used synthetic audio in a temporary build with a disposable text box. Both button clicks preserved focus. The first result reached the box. Switching fields during the next transcription prevented insertion and both paragraphs remained in the draft.

## Phase 4 · Test cover sheets

- [ ] Bundle Typst, fonts and reusable A4 templates.
- [ ] Enter test details, instructions, exercises and point totals.
- [ ] Save local presets and preview the finished sheet.
- [ ] Export a PDF or prepend the sheet to a test in the PDF workspace.
- [ ] Verify pagination, print layout and offline operation.

## Phase 5 · Distribution

- [ ] Build Windows installers with the offline WebView2 runtime.
- [ ] Build and test Linux and macOS packages.
- [ ] Install on a clean, disconnected machine. Restart and confirm preferences persist.
- [ ] Check for outbound traffic, document remnants and sensitive logs during normal use and failures.
- [ ] Publish tested builds through GitHub Releases.

Keep new suggestions in [the ideas file](do-to.md) until they are scheduled.
