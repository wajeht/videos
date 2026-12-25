import { afterEach, vi } from "bun:test";

import { createVuePlugin } from "../../../tools/bun/vue-plugin.js";

Bun.plugin(createVuePlugin());

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
