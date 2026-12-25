import fs from "node:fs";
import path from "node:path";

import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import type { BunPlugin } from "bun";

const root = path.resolve(import.meta.dir, "../..");
const clientDirectory = path.join(root, "src/vue");
const stylesheet = path.join(clientDirectory, "assets/tailwind.css");
const developmentStylesheet = path.join(root, "dist/dev/tailwind.css");

/** Compiles `tailwind.css` with the utility classes that the client source uses. */
async function compileStylesheet(): Promise<string> {
  const compiler = await compile(await Bun.file(stylesheet).text(), {
    base: path.dirname(stylesheet),
    onDependency: () => {},
  });
  const scanner = new Scanner({
    sources: [{ base: clientDirectory, pattern: "**/*.{html,ts,vue}", negated: false }],
  });
  return compiler.build(scanner.scan());
}

export const tailwindPlugin: BunPlugin = {
  name: "tailwind",
  setup(build) {
    build.onLoad({ filter: /\/tailwind\.css$/ }, async () => ({
      contents: await compileStylesheet(),
      loader: "css",
    }));
  },
};

/**
 * The development server only reloads files that change, and a new class changes a component
 * instead of `tailwind.css`. This keeps a compiled copy on disk that changes with the classes.
 */
export const tailwindDevelopmentPlugin: BunPlugin = {
  name: "tailwind-development",
  async setup(build) {
    let current = "";
    async function writeStylesheet(): Promise<void> {
      const css = await compileStylesheet();
      if (css === current) return;
      current = css;
      await Bun.write(developmentStylesheet, css);
    }
    await writeStylesheet();
    fs.watch(clientDirectory, { recursive: true }, () => {
      writeStylesheet().catch((error) => console.error(error));
    });
    build.onResolve({ filter: /\/tailwind\.css$/ }, () => ({ path: developmentStylesheet }));
  },
};
