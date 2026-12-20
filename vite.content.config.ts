import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/src/content",
    emptyOutDir: false,
    lib: {
      name: "ClearBrowseContent",
      entry: "src/content/cosmetic-filter.ts",
      formats: ["iife"],
      fileName: () => "cosmetic-filter.js",
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});
