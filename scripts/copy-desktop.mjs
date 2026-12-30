import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const name = process.platform === "win32" ? "office-utilities.exe" : "office-utilities";
const destination = join("installation", name);
await mkdir("installation", { recursive: true });
await copyFile(join("target", "release", name), destination);
console.log(`Desktop app ready at ${destination}`);
