#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const target = process.argv[2];
if (!["chrome", "edge", "firefox"].includes(target)) {
  console.error(`build-browser: expected chrome, edge, or firefox; got "${target ?? ""}"`);
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = { ...process.env, CLEARBROWSE_BROWSER_TARGET: target };
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

run(npm, ["run", "build"], { env, shell: process.platform === "win32" });
run(process.execPath, ["scripts/prepare-browser.mjs", target], { env });
run(process.execPath, ["scripts/verify-dist.mjs"], { env });

function run(command, args, options) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
