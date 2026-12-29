import { defineConfig } from "vitest/config";
import { viteStaticCopy } from "vite-plugin-static-copy";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [
    react(),
    tailwind(),
    viteStaticCopy({
      targets: ["cmaps", "standard_fonts", "iccs", "wasm"].map((dir) => ({
        src: "node_modules/pdfjs-dist/" + dir,
        dest: "pdf-assets",
      })),
    }),
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  optimizeDeps: { include: ["@neslinesli93/qpdf-wasm", "fflate"] },
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/target/**"] },
  },
  test: { include: ["src/**/*.test.{ts,tsx}"], environment: "jsdom" },
});
