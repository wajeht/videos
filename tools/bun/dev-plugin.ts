import type { BunPlugin } from "bun";

import { tailwindDevelopmentPlugin } from "./tailwind-plugin.js";
import { createVuePlugin } from "./vue-plugin.js";

/** Loaded by `[serve.static]` in bunfig.toml when the development server bundles the client. */
const devPlugin: BunPlugin = {
  name: "client",
  async setup(build) {
    // Bun does not resolve root-relative links, so point them at the files in public/.
    build.onLoad({ filter: /\/index\.html$/ }, async ({ path: filename }) => {
      const html = await Bun.file(filename).text();
      return { contents: html.replaceAll('href="/', 'href="../../public/'), loader: "html" };
    });
    await createVuePlugin({ hot: true, styles: true }).setup(build);
    await tailwindDevelopmentPlugin.setup(build);
  },
};

export default devPlugin;
