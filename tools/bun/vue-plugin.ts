import { createHash } from "node:crypto";
import path from "node:path";

import type { BunPlugin } from "bun";
import { compileScript, compileStyle, compileTemplate, parse } from "vue/compiler-sfc";

const styleNamespace = "vue-style";

export interface VuePluginOptions {
  /** Accept hot updates from the development server. */
  hot?: boolean;
  /** Emit `<style>` blocks. Tests have no use for them. */
  styles?: boolean;
}

function componentId(filename: string): string {
  const relative = path.relative(process.cwd(), filename);
  return createHash("sha256").update(relative).digest("hex").slice(0, 8);
}

async function parseComponent(filename: string) {
  const { descriptor, errors } = parse(await Bun.file(filename).text(), { filename });
  if (errors[0]) throw errors[0];
  return descriptor;
}

async function compileComponent(filename: string, { hot, styles }: VuePluginOptions) {
  const descriptor = await parseComponent(filename);
  const id = componentId(filename);
  const isScoped = descriptor.styles.some((style) => style.scoped);
  const scopeId = `data-v-${id}`;
  const lines: string[] = [];

  if (descriptor.scriptSetup) {
    const script = compileScript(descriptor, {
      id,
      genDefaultAs: "component",
      inlineTemplate: true,
      isProd: !hot,
      templateOptions: { scoped: isScoped, transformAssetUrls: false },
    });
    lines.push(script.content);
  } else {
    const template = compileTemplate({
      id,
      filename,
      source: descriptor.template?.content ?? "",
      scoped: isScoped,
      transformAssetUrls: false,
    });
    if (template.errors[0]) throw template.errors[0];
    lines.push(template.code, "const component = { render };");
  }

  if (styles) {
    for (const index of descriptor.styles.keys()) {
      const request = `${styleNamespace}:${filename}?${index}`;
      lines.push(`import ${JSON.stringify(request)};`);
    }
  }
  if (isScoped) lines.push(`component.__scopeId = ${JSON.stringify(scopeId)};`);
  if (hot) {
    lines.push(
      `component.__hmrId = ${JSON.stringify(id)};`,
      "__VUE_HMR_RUNTIME__.createRecord(component.__hmrId, component);",
      "import.meta.hot.accept((updated) => {",
      "  if (updated) __VUE_HMR_RUNTIME__.reload(updated.default.__hmrId, updated.default);",
      "});",
    );
  }
  lines.push("export default component;");
  return lines.join("\n");
}

async function compileComponentStyle(request: string): Promise<string> {
  const [filename, index] = request.split("?");
  const descriptor = await parseComponent(filename!);
  const style = descriptor.styles[Number(index)]!;
  const result = compileStyle({
    id: `data-v-${componentId(filename!)}`,
    filename: filename!,
    source: style.content,
    scoped: style.scoped,
  });
  if (result.errors[0]) throw result.errors[0];
  return result.code;
}

export function createVuePlugin(options: VuePluginOptions = {}): BunPlugin {
  return {
    name: "vue",
    setup(build) {
      build.onLoad({ filter: /\.vue$/ }, async ({ path: filename }) => ({
        contents: await compileComponent(filename, options),
        loader: "ts",
      }));
      if (!options.styles) return;
      build.onResolve({ filter: /^vue-style:/ }, ({ path: request }) => ({
        path: request.slice(styleNamespace.length + 1),
        namespace: styleNamespace,
      }));
      build.onLoad({ filter: /.*/, namespace: styleNamespace }, async ({ path: request }) => ({
        contents: await compileComponentStyle(request),
        loader: "css",
      }));
    },
  };
}
