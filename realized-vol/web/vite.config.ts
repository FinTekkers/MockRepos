import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [sveltekit()],
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WEB_PORT ?? 5195),
    strictPort: true,
    // node_modules, shared/ and data/ live one level up, in the project folder.
    fs: { allow: [".."] },
  },
});
