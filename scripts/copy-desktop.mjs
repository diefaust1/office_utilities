import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const name = process.platform === "win32" ? "office-utilities.exe" : "office-utilities";
const destination = join("bin", name);
await mkdir("bin", { recursive: true });
await copyFile(join("target", "debug", name), destination);
console.log(`Desktop app ready at ${destination}`);
