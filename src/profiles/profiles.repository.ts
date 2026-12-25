import crypto from "node:crypto";

import { and, eq, lte, max } from "drizzle-orm";

import type { DatabaseConnection, DatabaseExecutor } from "../db/db.js";
import { authSessions, profiles, profileSettings, profileUnlockAttempts } from "../db/schema.js";
import type { ProfileDto, UpdateProfileInput } from "./profiles.schema.js";
import type { AttemptReservation } from "../auth/auth.repository.js";

export type ProfileRow = typeof profiles.$inferSelect;

export function profileDto(row: ProfileRow): ProfileDto {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    isLocked: row.password_hash !== null,
  };
}
export type ProfileMutationResult =
  "ok" | "forbidden" | "not_found" | "admin_required" | "password_required";
export type ProfileMutation =
  | { kind: "details"; input: UpdateProfileInput }
  | { kind: "password"; passwordHash: string | null }
  | { kind: "delete" };

function mutationPermission(
  actor: ProfileRow,
  target: ProfileRow,
  mutation: ProfileMutation,
): ProfileMutationResult {
  if (actor.role !== "admin") {
    if (actor.id !== target.id || mutation.kind === "delete") return "forbidden";
  }
  if (mutation.kind === "delete" && target.role === "admin") return "admin_required";
  if (mutation.kind === "password" && target.role === "admin" && !mutation.passwordHash)
    return "password_required";
  return "ok";
}

export function insertProfile(
  database: DatabaseExecutor,
  input: Pick<ProfileDto, "name" | "role">,
  passwordHash: string | null,
): ProfileDto {
  const now = new Date().toISOString();
  const last = database
    .select({ order: max(profiles.sort_order) })
    .from(profiles)
    .get();
  const row: ProfileRow = {
    id: crypto.randomUUID(),
    name: input.name,
    role: input.role,
    password_hash: passwordHash,
    sort_order: (last?.order ?? -1) + 1,
    created_at: now,
    updated_at: now,
  };
  database.insert(profiles).values(row).run();
  database
    .insert(profileSettings)
    .values({ profile_id: row.id, key: "library_page_size", value: "24", updated_at: now })
    .run();
  return profileDto(row);
}

function getProfile(database: DatabaseExecutor, id: string): ProfileRow | undefined {
  return database.select().from(profiles).where(eq(profiles.id, id)).get();
}

export function createProfilesRepository(database: DatabaseConnection) {
  return {
    async listProfiles(): Promise<ProfileDto[]> {
      return database
        .select()
        .from(profiles)
        .orderBy(profiles.sort_order, profiles.id)
        .all()
        .map(profileDto);
    },
    async findProfile(id: string): Promise<ProfileRow | undefined> {
      return getProfile(database, id);
    },
    async createProfile(
      actorId: string,
      input: UpdateProfileInput,
      passwordHash: string | null,
    ): Promise<ProfileDto | null> {
      return database.transaction((transaction) => {
        if (getProfile(transaction, actorId)?.role !== "admin") return null;
        return insertProfile(transaction, { name: input.name, role: "member" }, passwordHash);
      });
    },
    async mutateProfile(
      actorId: string,
      id: string,
      mutation: ProfileMutation,
    ): Promise<ProfileMutationResult> {
      return database.transaction((transaction) => {
        const actor = getProfile(transaction, actorId);
        const target = getProfile(transaction, id);
        if (!actor) return "forbidden";
        if (!target) return "not_found";
        const permission = mutationPermission(actor, target, mutation);
        if (permission !== "ok") return permission;
        if (mutation.kind === "delete") {
          transaction.delete(profiles).where(eq(profiles.id, id)).run();
          return "ok";
        }
        if (mutation.kind === "password") {
          transaction
            .update(authSessions)
            .set({ profile_id: null, profile_selection_key: null })
            .where(eq(authSessions.profile_id, id))
            .run();
        }
        const changes =
          mutation.kind === "password"
            ? { password_hash: mutation.passwordHash }
            : { name: mutation.input.name };
        transaction
          .update(profiles)
          .set({ ...changes, updated_at: new Date().toISOString() })
          .where(eq(profiles.id, id))
          .run();
        return "ok";
      });
    },
    async selectProfile(sessionKey: string, profile: ProfileRow): Promise<boolean> {
      return database.transaction((transaction) => {
        // Recheck the lock after password verification in case another session changed it.
        const current = getProfile(transaction, profile.id);
        if (!current || current.password_hash !== profile.password_hash) return false;
        const updated = transaction
          .update(authSessions)
          .set({
            profile_id: profile.id,
            profile_selection_key: crypto.randomBytes(24).toString("hex"),
          })
          .where(eq(authSessions.session_key, sessionKey))
          .returning({ key: authSessions.session_key })
          .get();
        return updated !== undefined;
      });
    },
    async clearProfile(sessionKey: string): Promise<void> {
      database
        .update(authSessions)
        .set({ profile_id: null, profile_selection_key: null })
        .where(eq(authSessions.session_key, sessionKey))
        .run();
    },
    async reserveUnlockAttempt(
      profileId: string,
      clientKey: string,
      now: number,
      windowMs: number,
      maxAttempts: number,
    ): Promise<AttemptReservation> {
      return database.transaction((transaction) => {
        transaction
          .delete(profileUnlockAttempts)
          .where(lte(profileUnlockAttempts.reset_at, now))
          .run();
        const current = transaction
          .select()
          .from(profileUnlockAttempts)
          .where(isUnlockAttempt(profileId, clientKey))
          .get();
        const resetAt = current?.reset_at ?? now + windowMs;
        const failures = (current?.failures ?? 0) + 1;
        if (failures > maxAttempts) return { allowed: false, resetAt };
        transaction
          .insert(profileUnlockAttempts)
          .values({ profile_id: profileId, client_key: clientKey, failures, reset_at: resetAt })
          .onConflictDoUpdate({
            target: [profileUnlockAttempts.profile_id, profileUnlockAttempts.client_key],
            set: { failures },
          })
          .run();
        return { allowed: true };
      });
    },
    async clearUnlockFailures(profileId: string, clientKey: string): Promise<void> {
      database.delete(profileUnlockAttempts).where(isUnlockAttempt(profileId, clientKey)).run();
    },
  };
}

function isUnlockAttempt(profileId: string, clientKey: string) {
  return and(
    eq(profileUnlockAttempts.profile_id, profileId),
    eq(profileUnlockAttempts.client_key, clientKey),
  );
}

export type ProfilesRepository = ReturnType<typeof createProfilesRepository>;
