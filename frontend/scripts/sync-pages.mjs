import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const frontendDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(frontendDir, "..");
const distDir = path.join(frontendDir, "dist");

if (!fs.existsSync(path.join(distDir, "index.html"))) {
  throw new Error(`Missing build output at ${distDir}. Run 'npm run build' first.`);
}

// Replace root GitHub Pages static artifacts cleanly
const rootAssetsDir = path.join(repoRoot, "assets");
const rootDataDir = path.join(repoRoot, "data");

fs.rmSync(rootAssetsDir, { recursive: true, force: true });
fs.rmSync(rootDataDir, { recursive: true, force: true });

fs.copyFileSync(path.join(distDir, "index.html"), path.join(repoRoot, "index.html"));
fs.cpSync(path.join(distDir, "assets"), rootAssetsDir, { recursive: true });

const distDataDir = path.join(distDir, "data");
if (fs.existsSync(distDataDir)) {
  fs.cpSync(distDataDir, rootDataDir, { recursive: true });
}

fs.writeFileSync(path.join(repoRoot, ".nojekyll"), "", "utf8");

console.log(`Synced static GitHub Pages build from ${distDir} -> ${repoRoot}`);
