import { cp, copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

await mkdir("dist/icons", { recursive: true });
await copyFile("public/manifest.json", "dist/manifest.json");
await copyFile("public/manager.css", "dist/manager.css");
await cp("public/icons", "dist/icons", { recursive: true });

await cp("public/_locales", "dist/_locales", { recursive: true });
