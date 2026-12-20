import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  logLevel: "warn",
  build: {
    outDir: "scripts/generated",
    emptyOutDir: true,
    lib: {
      entry: "src/filters/filter-converter.ts",
      formats: ["es"],
      fileName: () => "filter-converter.mjs",
    },
  },
});
