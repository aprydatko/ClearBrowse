import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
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
const out = join(root, target ? `clearbrowse-${target}-v${version}.zip` : `clearbrowse-v${version}.zip`);
rmSync(out, { force: true });
execFileSync("zip", ["-qr", out, "."], { cwd: dist, stdio: "inherit" });
console.log(`packaged ${out}`);
