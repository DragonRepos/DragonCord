// Regenerate the wallpaper from the canonical brand SVG.
// Artwork tooling only: Python 3, Pillow, Inkscape. Runtime uses the checked-in PNG.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const script = fileURLToPath(new URL("./generate-dragon-brand.py", import.meta.url));
const result = spawnSync("python3", [script, "--wallpaper-only"], { stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
