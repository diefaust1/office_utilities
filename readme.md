# office_utilities

A collection of office tools designed to work without an internet connection.

## Offline use

Once installed, each utility should let you open, process, and save files locally, even when your device is offline. Core features should work without a cloud account or an external service.

## Project status

The `dev` branch contains the desktop dashboard, navigation and appearance settings. PDF editing and test cover sheets are planned. Follow the [roadmap](docs/roadmap.md) or add [ideas](docs/do-to.md).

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

## Adding a utility

Register the tool in `src/app/toolRegistry.ts` and add its screen under `src/features/`. Keep file processing in a Rust library under `crates/` and connect it through narrow Tauri commands in `src-tauri/`. Include an example and test the workflow with the network disconnected. Use synthetic fixtures only in this public repository.
