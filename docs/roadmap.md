# Office Utilities roadmap

**Current milestone — Phase 2 implemented on `dev`.** The PDF workspace can preview, edit, merge, extract and split pages. See the [usage guide](../readme.md#pdf-workspace) for supported documents and limitations.

**Next step** — Check native saving and cancellation on a disconnected Windows machine, then start the test cover sheet generator.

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
