import { readAppVersion } from "../../tools/bun/app-version.js" with { type: "macro" };

export const appVersion = readAppVersion();
