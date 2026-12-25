import { hashPassword } from "../auth/password.js";
import type { Configuration } from "../config.js";
import type { ProfilesRepository } from "./profiles.repository.js";
import type { CreateProfileInput, UpdateProfileInput } from "./profiles.schema.js";

type SelectProfileResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "incorrect_password" | "changed" }
  | { ok: false; reason: "rate_limited"; retryAfter: number };

export function createProfilesService(
  repository: ProfilesRepository,
  configuration: Configuration,
) {
  return {
    listProfiles: () => repository.listProfiles(),
    clearProfile: (sessionKey: string) => repository.clearProfile(sessionKey),

    async createProfile(actorId: string, input: CreateProfileInput) {
      const hash =
        input.password === null ? null : await hashPassword(input.password, configuration.app.env);
      return repository.createProfile(actorId, input, hash);
    },

    updateProfile(actorId: string, profileId: string, input: UpdateProfileInput) {
      return repository.mutateProfile(actorId, profileId, { kind: "details", input });
    },

    async changePassword(actorId: string, profileId: string, password: string | null) {
      const passwordHash =
        password === null ? null : await hashPassword(password, configuration.app.env);
      return repository.mutateProfile(actorId, profileId, { kind: "password", passwordHash });
    },

    deleteProfile(actorId: string, profileId: string) {
      return repository.mutateProfile(actorId, profileId, { kind: "delete" });
    },

    async selectProfile(
      sessionKey: string,
      profileId: string,
      password: string,
      clientKey: string,
    ): Promise<SelectProfileResult> {
      const profile = await repository.findProfile(profileId);
      if (!profile) return { ok: false, reason: "not_found" };
      const now = Date.now();
      const attempt = await repository.reserveUnlockAttempt(
        profileId,
        clientKey,
        now,
        configuration.auth.loginWindowMs,
        configuration.auth.loginMaxAttempts,
      );
      if (!attempt.allowed) {
        return {
          ok: false,
          reason: "rate_limited",
          retryAfter: Math.max(1, Math.ceil((attempt.resetAt - now) / 1000)),
        };
      }
      if (profile.password_hash && !(await Bun.password.verify(password, profile.password_hash))) {
        return { ok: false, reason: "incorrect_password" };
      }
      if (!(await repository.selectProfile(sessionKey, profile)))
        return { ok: false, reason: "changed" };
      await repository.clearUnlockFailures(profileId, clientKey);
      return { ok: true };
    },
  };
}

export type ProfilesService = ReturnType<typeof createProfilesService>;
