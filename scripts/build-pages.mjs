#!/usr/bin/env node
// Assembles the pure-static GitHub Pages site in ./_site/ (zero backend / zero Python at runtime).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SITE = path.join(ROOT, "_site");
const OC = path.join(ROOT, "open-cambridge");

execSync("npm run build:prod", { cwd: ROOT, stdio: "inherit" });

fs.rmSync(SITE, { recursive: true, force: true });
fs.mkdirSync(SITE, { recursive: true });

function copyFile(src, relDst) {
  const dst = path.join(SITE, relDst);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function copyDir(srcDir, relDst, filter = () => true) {
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dstRel = path.join(relDst, entry.name);
    if (entry.isDirectory()) {
      copyDir(src, dstRel, filter);
    } else if (filter(entry.name, src)) {
      copyFile(src, dstRel);
    }
  }
}

// App shell & minified bundle
copyFile(path.join(ROOT, "index.html"), "index.html");
copyFile(path.join(ROOT, "manifest.webmanifest"), "manifest.webmanifest");
copyFile(path.join(ROOT, "CREDITS.md"), "CREDITS.md");
copyFile(path.join(ROOT, "dist/game.js"), "dist/game.js");
fs.writeFileSync(path.join(SITE, ".nojekyll"), "");

// CC0 vehicle & traffic GLB meshes + original UI artwork
copyDir(
  path.join(ROOT, "assets"),
  "assets",
  (name) => name.endsWith(".glb") || name.endsWith(".webp") || name.endsWith(".png") || name.endsWith(".jpg"),
);

// Only the static Open Cambridge runtime files actually fetched by the browser
for (const f of [
  "data/terrain.json",
  "walk/sites.dat",
  "walk/streets.json.gz",
  "walk/porches.json.gz",
  "walk/ancillaries.json.gz",
  "walk/sidewalks.json.gz",
  "walk/neighborhood-paint.json.gz",
  "walk/tree-inventory.json.gz",
  "walk/sky-stars.json.gz",
  "walk/memorial-buildings.json",
  "tour/traffic/evsedan24.glb",
  "tour/traffic/fastback24.glb",
  "tour/traffic/suv90.glb",
  "tour/traffic/README.md",
]) {
  copyFile(path.join(OC, f), f);
}
copyDir(path.join(OC, "walk/tiles"), "walk/tiles", (name) => name.endsWith(".bin") || name === "index.json");

console.log("Static site assembled in ./_site/");
