# office_utilities

A collection of office tools designed to work without an internet connection.

**Windows quick start** — Open the [installation folder](installation/) and double-click `office-utilities.exe`. For a fresh clone, follow [Run locally](#run-locally) to build the executable first.

## Offline use

Once installed, each utility should let you open, process, and save files locally, even when your device is offline. Core features should work without a cloud account or an external service.

## Project status

The `dev` branch includes a PDF workspace and offline dictation. Test cover sheets are planned. Follow the [roadmap](docs/roadmap.md) or add [ideas](docs/do-to.md).

## PDF workspace

1. Open **PDF workspace** and choose or drop local PDFs. Additional files append to the current document.
2. Drag a page into position, or select one page and use the arrow buttons. Click multiple pages to select them, or Shift-click to select a range. Use the magnifier for a larger preview.
3. Rotate, duplicate or remove selected pages. Undo and redo retain up to 50 edits. The workspace survives navigation until you clear it or close the app.
4. Choose **Export PDF** to merge the current pages, **Extract** to save selected pages in workspace order, or **Split** to save groups of pages in a ZIP. Use a new filename in the desktop app.

For example, to make a three-page test, open a cover PDF followed by a two-page test, arrange the pages and choose **Export PDF**. To get separate files instead, choose **Split**, set one page per file and save the ZIP.

Documents are processed in memory. Large files can exhaust available memory. Protected PDFs, interactive forms and signed documents are unsupported. Bookmarks are omitted. Removing pages is not secure redaction. Choose a local folder outside cloud sync if documents must stay on the device.

## Offline dictation

1. Open **Offline dictation** in the desktop app, select a microphone and keep **Mixed German/English** or select another language mode.
2. Choose **Start recording**. **Pause** releases the microphone and **Resume** continues the same recording. The timer counts captured speech and silence, excluding pauses. Hiding the app pauses capture when the webview reports it is hidden, unless you enabled Desktop dictation or Active Overlay.
3. Choose **Stop and transcribe** to process the audio locally. At 30 minutes of captured audio, the app starts transcription automatically. **Discard** cancels capture or processing. Leaving the tool discards unfinished recordings.
4. Edit the text in **Transcript**. Each new transcription appends a paragraph. You can switch tools without losing the completed draft. Use **Clear** to remove it. Closing the app loses unsaved text.
5. Choose **Copy** or export the edited text as a new UTF-8 TXT or Markdown file. Markdown preserves any formatting characters you typed. The system clipboard may retain or sync text. Choose a local folder outside cloud sync for private exports.

The app reserves about 110 MiB for a recording, processes it in memory and wipes its sample buffer when released. It writes no audio files and keeps no transcript history on disk.

The CPU engine uses [whisper.cpp](https://github.com/ggml-org/whisper.cpp). On a new machine, obtain [ggml-small.bin](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small.bin) once, or bring it on a USB drive. Choose **Import model**. The app verifies the original multilingual Small file against a pinned SHA-256 digest and stores it in the local app data folder under `models/ggml-small.bin`. It does not download the model or send audio to a service. English-only and quantized variants are unsupported.

### Language modes

- **Mixed German/English** is the default. Whisper Small compares German and English after quiet gaps of about 0.75 seconds. It groups short phrases and checks less frequently on long recordings to limit CPU use. Background noise can hide pauses. For individual words within a sentence, add vocabulary hints.
- **Automatic** lets Whisper detect one main language for the final recording or file. The live preview may make a different guess on shorter audio.
- **English** and **Deutsch** keep a fixed language throughout.

All modes run locally with translation disabled. Whisper can still misspell or translate individual words. Mixed takes additional processing time.

### Advanced transcription

- **Live preview** is on by default. During recording Whisper revises the recent audio every few seconds or after a quiet gap. The preview may lag, repeat or change words, especially on slower CPUs. Turn it off to save CPU time. Only the full pass after stopping adds text to the draft.
- **Pause after silence** defaults to Off. Choose 5, 10 or 20 seconds to release the microphone after sustained quiet. Click **Resume** to continue. This uses volume, so background noise can keep the recorder active and quiet voices may trigger a pause.
- **Transcribe file** opens a local file picker for WAV, MP3, FLAC, Ogg Vorbis and M4A (AAC). Select the spoken language first. Files over 30 minutes are rejected. The app reads the original without changing it and does not open the microphone.
- **Vocabulary hints** accepts up to 120 characters of names or terms, such as `Köln, Physik, Pythagoras`. The words guide recognition but cannot guarantee the spelling. Hints are temporary unless you choose **Save hints locally**. This stores them as plain text in the app’s local webview storage for future sessions. **Forget saved hints** removes the saved list and clears the field.
- **Spoken formatting** defaults to Off. Mixed and Automatic recognize commands in both languages. When enabled, matching words in recordings and imported files are converted to formatting. For example, “Notes new paragraph first question mark” produces two paragraphs ending in “first?”. Disable this option to preserve literal command words.

| Result | English | German |
| --- | --- | --- |
| Paragraph | new paragraph | neuer Absatz |
| Line break | new line | neue Zeile |
| List item | bullet point | Aufzählungspunkt |
| Punctuation | comma, full stop, colon | Komma, Punkt, Doppelpunkt |
| Question or exclamation | question mark, exclamation mark | Fragezeichen, Ausrufezeichen |

### Active Overlay on Windows

1. Open **Offline dictation** and wait for **Ready offline**. Under **Active Overlay**, choose **Activate overlay**. The floating bar works independently of the desktop shortcuts. Drag its grip to move it. You can minimize the main window or use **Hide to tray**.
2. Place the cursor in an editable field in another application. Click **Dictate**, speak and click **Stop**. Keep the same field focused through transcription. The bar shows recording time, processing and the result status without showing your words.
3. Every completed result is appended to the current **Transcript**. Only recordings started on the bar can type automatically into another app. **Text sent** means Windows accepted the keystrokes. Check the destination because an app can ignore them. **Transcript only** means you should use the draft instead.
4. Click **×** when idle or choose **Deactivate overlay** to close the bar. Leaving dictation disables it and cancels unfinished work. Export your draft before closing the app.

The overlay checks the original field with Windows UI Automation. A detected focus change, an unsupported, read-only or password field, or a result longer than 4,096 UTF-16 units prevents automatic insertion. Line breaks and tabs become spaces in the destination. The draft keeps the formatting. The app does not use the clipboard or press Enter. Other apps may store or sync text as soon as it is typed.

### Desktop dictation

1. Open **Offline dictation**, wait for **Ready offline**, and select **Desktop dictation**. The app registers **Ctrl+Alt+D** for this session. A shortcut conflict leaves the setting off.
2. Choose **Hide to tray** or switch to another application. Press **Ctrl+Alt+D** to start a recording and again to stop and transcribe. The floating indicator shows status and elapsed time. It does not display speech or draft text.
3. Use the Office Utilities tray menu to show or hide the window, open dictation, start or stop recording, pause, resume, discard or quit. Recording controls require desktop dictation. Switching tools disables the shortcuts. Closing the main window exits the app and loses unsaved drafts.
4. On Windows, optionally select **Allow insertion into other apps** before recording. Once the indicator offers insertion, focus the intended text field and press **Ctrl+Alt+I** within 60 seconds. Keep the same field focused until the indicator changes. This sends only the latest microphone result once. This shortcut never uses the clipboard. Automatic insertion is separate and requires starting a recording with the overlay.

Insertion checks for an enabled, focused edit or document control outside Office Utilities, rejects controls reported as password fields and checks focus again before typing. Windows and individual apps may block or ignore simulated input. Check the destination before retrying. Line breaks and tabs become spaces to avoid triggering actions. For multiline text, results over 4,096 UTF-16 units, imported files or unsupported destinations, use **Copy** or **Export**. Editing the draft, starting another recording or disabling desktop dictation cancels the offer. Other applications may store or sync inserted text.

## Run locally

Install Node.js 24, stable Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. On Windows these include the MSVC C++ build tools and WebView2. Building whisper.cpp also requires CMake and libclang. On Windows install the C++ CMake tools in Visual Studio and LLVM, then set `LIBCLANG_PATH` to the directory containing `libclang.dll` if necessary. Linux builds require ALSA development headers. Initial dependency downloads require an internet connection.

```sh
npm ci
npm run build:desktop
```

Close the running app before rebuilding. `npm run build:desktop` copies the optimized release executable from `target/release/` to `installation/`. On Windows it opens without a console window.

For development, use `npm run tauri dev` for live reload or `npm run build:desktop:debug` for a standalone debug executable in `target/debug/`. Both leave the release copy in `installation/` unchanged.

For a browser preview, run `npm run dev`. This preview uses browser storage. The desktop app saves the theme in its own local preferences file.

## Check the project

```sh
npm test
cargo test --workspace --locked
npm run build:desktop
```

Both standalone builds embed the frontend and use the platform webview. They run without a development server.

After building, run `npm run test:e2e` with Microsoft Edge installed. The tests generate synthetic PDFs, run a local preview server and inspect the exported PDFs and ZIP. They do not operate the desktop Save dialog.

## Adding a utility

Register the tool in `src/app/toolRegistry.ts` and add its screen under `src/features/`. Keep file processing in a Rust library under `crates/` and connect it through narrow Tauri commands in `src-tauri/`. Include an example and test the workflow with the network disconnected. Use synthetic fixtures only in this public repository.
