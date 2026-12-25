import { version } from "../../package.json";

/** Runs as a Bun macro, so clients embed the version they were built with. */
export function readAppVersion(): string {
  return (Bun.env.APP_VERSION?.trim() || version).replace(/^v/, "");
}
