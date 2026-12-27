import { defineConfig } from "vite";

export default defineConfig({
  // Relative paths, so the build works from any folder Django serves it from.
  base: "./",
  build: {
    // Fonts are inlined: the sleeves are painted with them, so they must be ready first.
    assetsInlineLimit: 100_000,
    chunkSizeWarningLimit: 1500,
    // One style sheet, because the page only links to one.
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        entryFileNames: "assets/wall.js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/wall[extname]",
      },
    },
  },
});
