import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
if (!existsSync(join(dist, "manifest.json"))) {
  console.error("package: dist/manifest.json missing — run `npm run build` first");
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const target = process.argv[2];
if (target && !["chrome", "edge", "firefox"].includes(target)) {
  console.error(`package: unsupported browser target "${target}"`);
  process.exit(1);
}
const outputDirectory = process.env.CLEARBROWSE_PACKAGE_OUTPUT_DIR
  ? resolve(root, process.env.CLEARBROWSE_PACKAGE_OUTPUT_DIR)
  : root;
const out = join(outputDirectory, target ? `clearbrowse-${target}-v${version}.zip` : `clearbrowse-v${version}.zip`);
mkdirSync(outputDirectory, { recursive: true });
if (process.env.CLEARBROWSE_PACKAGE_OUTPUT_DIR) {
  if (existsSync(out)) {
    console.error(`package: refusing to overwrite existing release asset: ${out}`);
    process.exit(1);
  }
} else {
  rmSync(out, { force: true });
}
execFileSync("zip", ["-qr", out, "."], { cwd: dist, stdio: "inherit" });
console.log(`packaged ${out}`);
