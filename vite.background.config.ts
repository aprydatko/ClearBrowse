import { defineConfig } from "vite";

export default defineConfig({
  define: {
    __CLEARBROWSE_FIREFOX__: JSON.stringify(process.env.CLEARBROWSE_BROWSER_TARGET === "firefox"),
  },
  publicDir: false,
  build: {
    outDir: "dist/src/background",
    emptyOutDir: false,
    lib: {
      name: "ClearBrowseServiceWorker",
      entry: "src/background/service-worker.ts",
      formats: ["iife"],
      fileName: () => "service-worker.js",
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});
