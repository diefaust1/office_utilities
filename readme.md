# office_utilities

A collection of office tools designed to work without an internet connection.

## Offline use

Once installed, each utility should let you open, process, and save files locally, even when your device is offline. Core features should work without a cloud account or an external service.

## Project status

The `dev` branch includes a working PDF workspace. Test cover sheets are planned. Follow the [roadmap](docs/roadmap.md) or add [ideas](docs/do-to.md).

## PDF workspace

1. Open **PDF workspace** and choose or drop local PDFs. Additional files append to the current document.
2. Drag a page into position, or select one page and use the arrow buttons. Click multiple pages to select them, or Shift-click to select a range. Use the magnifier for a larger preview.
3. Rotate, duplicate or remove selected pages. Undo and redo retain up to 50 edits. The workspace survives navigation until you clear it or close the app.
4. Choose **Export PDF** to merge the current pages, **Extract** to save selected pages in workspace order, or **Split** to save groups of pages in a ZIP. Use a new filename in the desktop app.

For example, to make a three-page test, open a cover PDF followed by a two-page test, arrange the pages and choose **Export PDF**. To get separate files instead, choose **Split**, set one page per file and save the ZIP.

Documents are processed in memory. Large files can exhaust available memory. Protected PDFs, interactive forms and signed documents are unsupported. Bookmarks are omitted. Removing pages is not secure redaction. Choose a local folder outside cloud sync if documents must stay on the device.

## Run locally

Install Node.js 24, stable Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. On Windows these include the MSVC C++ build tools and WebView2. Initial dependency downloads require an internet connection.

```sh
npm ci
npm run tauri dev
```

For a browser preview, run `npm run dev`. This preview uses browser storage. The desktop app saves the theme in its own local preferences file.

## Check the project

```sh
npm test
cargo test --workspace --locked
npm run tauri build -- --debug --no-bundle -- --locked
```

The last command builds the frontend and embeds it in a standalone debug executable under `target/debug/`. The executable needs the platform webview and runs without a development server.

After building, run `npm run test:e2e` with Microsoft Edge installed. The tests generate synthetic PDFs, run a local preview server and inspect the exported PDFs and ZIP. They do not operate the desktop Save dialog.

## Adding a utility

Register the tool in `src/app/toolRegistry.ts` and add its screen under `src/features/`. Keep file processing in a Rust library under `crates/` and connect it through narrow Tauri commands in `src-tauri/`. Include an example and test the workflow with the network disconnected. Use synthetic fixtures only in this public repository.
