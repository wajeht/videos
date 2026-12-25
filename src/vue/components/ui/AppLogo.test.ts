// @vitest-environment happy-dom

import { mount } from "@vue/test-utils";
import { describe, expect, it } from "bun:test";

import AppLogo from "./AppLogo.vue";

describe("AppLogo", () => {
  it("renders the Videos brand", () => {
    expect(mount(AppLogo).text()).toContain("Videos");
  });
});
