import { defineConfig } from "vite";

export default defineConfig({
  // Path relatif supaya build jalan di root maupun subpath GitHub Pages (/billiard-web/).
  base: "./",
  build: {
    target: "es2022",
  },
});
