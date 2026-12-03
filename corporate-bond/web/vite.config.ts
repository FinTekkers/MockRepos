import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [sveltekit()],
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WEB_PORT ?? 5178),
    strictPort: true,
    // node_modules and shared/ live one level up, in the project folder.
    fs: { allow: [".."] },
  },
});
