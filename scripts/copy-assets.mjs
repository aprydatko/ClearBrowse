import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
mkdirSync(join(dist, "icons"), { recursive: true });
mkdirSync(join(dist, "rules"), { recursive: true });
cpSync(join(root, "manifest.json"), join(dist, "manifest.json"));
cpSync(join(root, "public", "icons"), join(dist, "icons"), { recursive: true });
cpSync(join(root, "public", "rules"), join(dist, "rules"), { recursive: true });
cpSync(join(root, "LICENSE"), join(dist, "LICENSE"));
cpSync(join(root, "THIRD_PARTY_NOTICES.md"), join(dist, "THIRD_PARTY_NOTICES.md"));
console.log("assets copied to dist/");
