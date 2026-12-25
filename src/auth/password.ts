import type { AppEnvironment } from "../config.js";

export function hashPassword(password: string, environment: AppEnvironment): Promise<string> {
  return Bun.password.hash(password, {
    algorithm: "bcrypt",
    cost: environment === "testing" ? 4 : 12,
  });
}
