import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { defineConfig, devices } from "@playwright/test";

const runtimeDirectory = path.join(os.tmpdir(), "videos-pwa-tests");
const dataDirectory = path.join(runtimeDirectory, "data");
const videosDirectory = path.join(runtimeDirectory, "videos");

fs.rmSync(runtimeDirectory, { recursive: true, force: true });
fs.mkdirSync(dataDirectory, { recursive: true });
fs.mkdirSync(videosDirectory, { recursive: true });

export default defineConfig({
  testDir: "src/vue",
  testMatch: "**/*.browser.test.ts",
  fullyParallel: false,
  workers: 4,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "bun run start",
    url: "http://127.0.0.1:4173/healthz",
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      APP_ENV: "production",
      APP_HOST: "127.0.0.1",
      APP_PORT: "4173",
      DATA_DIR: dataDirectory,
      VIDEOS_DIR: videosDirectory,
      SESSION_SECRET: "videos-playwright-session-secret-123456789",
      AUTH_SETUP_TOKEN: "videos-playwright-setup-token",
    },
  },
  projects: [
    {
      // Runs first on a clean data dir to test first-time admin profile setup.
      name: "setup",
      testMatch: "**/profiles.browser.test.ts",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "chromium",
      testIgnore: "**/profiles.browser.test.ts",
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
