# Office Utilities roadmap

**Current milestone — Phase 1 implemented on `dev`.** The desktop shell is ready for the first utility. Both tool pages currently describe planned features. No file processing is available yet.

**Next step** — Open a local PDF and display its page thumbnails without changing the source file.

## Phase 1 · Foundation

- [x] Set up Tauri 2, React, TypeScript, Vite and a Rust workspace.
- [x] Add Tailwind CSS, shadcn/ui, bundled Inter fonts and local icons.
- [x] Build the sidebar, dashboard and shared tool registry.
- [x] Add light, dark and system themes with local preferences.
- [x] Restrict web content and network connections in the production webview. Keep preference access behind typed Rust commands.
- [x] Add Vitest, Rust tests and a Windows GitHub Actions workflow.

Local checks passed on Windows for the frontend tests, TypeScript build, Rust tests and a Tauri debug executable with embedded assets. Desktop IPC is mocked in frontend tests. The installer and disconnected runtime checks below remain open.

## Phase 2 · PDF workspace

- [ ] Select or drop local PDF files and preview pages using bundled PDF.js.
- [ ] Track ordered page references, selections, undo and redo in memory.
- [ ] Rearrange, rotate, duplicate, extract and remove pages.
- [ ] Bundle qpdf for merging and splitting. Test forms, bookmarks and protected PDFs.
- [ ] Export new files without overwriting originals. Handle cancellation and clean up temporary files.
- [ ] Verify the workflow offline using synthetic documents.

## Phase 3 · Test cover sheets

- [ ] Bundle Typst, fonts and reusable A4 templates.
- [ ] Enter test details, instructions, exercises and point totals.
- [ ] Save local presets and preview the finished sheet.
- [ ] Export a PDF or prepend the sheet to a test in the PDF workspace.
- [ ] Verify pagination, print layout and offline operation.

## Phase 4 · Distribution

- [ ] Build Windows installers with the offline WebView2 runtime.
- [ ] Build and test Linux and macOS packages.
- [ ] Install on a clean, disconnected machine. Restart and confirm preferences persist.
- [ ] Check for outbound traffic, document remnants and sensitive logs during normal use and failures.
- [ ] Publish tested builds through GitHub Releases.

Keep new suggestions in [the ideas file](do-to.md) until they are scheduled.
