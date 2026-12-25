import fs from "node:fs/promises";

import { tailwindPlugin } from "./tools/bun/tailwind-plugin.js";
import { createVuePlugin } from "./tools/bun/vue-plugin.js";

const clientDirectory = "dist/client";

await fs.rm("dist", { recursive: true, force: true });
await fs.cp("public", clientDirectory, { recursive: true });

await Bun.build({
  entrypoints: ["src/vue/index.html"],
  outdir: clientDirectory,
  publicPath: "/",
  splitting: true,
  minify: true,
  define: {
    "process.env.NODE_ENV": '"production"',
    __VUE_OPTIONS_API__: "false",
    __VUE_PROD_DEVTOOLS__: "false",
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
  },
  naming: {
    entry: "[name].[ext]",
    chunk: "assets/[name]-[hash].[ext]",
    asset: "assets/[name]-[hash].[ext]",
  },
  // Files in public/ keep their names because the manifest and browsers request them by path.
  external: ["/*.ico", "/*.png", "/*.svg", "/*.webmanifest"],
  plugins: [createVuePlugin({ styles: true }), tailwindPlugin],
});

await Bun.build({
  entrypoints: ["src/server.ts"],
  minify: true,
  compile: {
    aot: true,
    trim: true,
    autoloadDotenv: true,
    assets: [clientDirectory, "src/db/migrations"],
    outfile: "dist/videos",
  },
});
