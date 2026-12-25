import { and, eq, lt, lte, or } from "drizzle-orm";

import type { DatabaseConnection, DatabaseExecutor } from "../db/db.js";
import { authCredentials, authLoginAttempts, authSessions, profiles } from "../db/schema.js";
import { insertProfile } from "../profiles/profiles.repository.js";

const credentialsId = 1;

export type AttemptReservation = { allowed: true } | { allowed: false; resetAt: number };

export interface StoredSession {
  activeAt: number;
  createdAt: number;
  sessionKey: string;
  profileId: string | null;
  profileSelectionKey: string | null;
}

export interface AuthRepository {
  getPasswordHash(): Promise<string | null>;
  setupCredentials(passwordHash: string): Promise<boolean>;
  isAdminConfigured(): Promise<boolean>;
  setupAdminProfile(name: string, passwordHash: string): Promise<boolean>;
  changePasswordHash(
    expectedHash: string,
    passwordHash: string,
    session: StoredSession,
  ): Promise<boolean>;
  reserveLoginAttempt(
    clientKey: string,
    now: number,
    windowMs: number,
    maxAttempts: number,
  ): Promise<AttemptReservation>;
  clearLoginFailures(clientKey: string): Promise<void>;
  createSession(session: StoredSession, passwordHash: string): Promise<boolean>;
  getSession(sessionKey: string): Promise<StoredSession | null>;
  updateSessionActivity(sessionKey: string, activeAt: number): Promise<void>;
  deleteSession(sessionKey: string): Promise<void>;
  deleteExpiredSessions(idleCutoff: number, absoluteCutoff: number): Promise<void>;
}

function insertSession(database: DatabaseExecutor, session: StoredSession): void {
  database
    .insert(authSessions)
    .values({
      session_key: session.sessionKey,
      created_at: session.createdAt,
      active_at: session.activeAt,
      profile_id: session.profileId,
      profile_selection_key: session.profileSelectionKey,
    })
    .run();
}

function isCurrentPassword(passwordHash: string) {
  return and(
    eq(authCredentials.id, credentialsId),
    eq(authCredentials.password_hash, passwordHash),
  );
}

export function createAuthRepository(database: DatabaseConnection): AuthRepository {
  return {
    async getPasswordHash() {
      const credentials = database
        .select()
        .from(authCredentials)
        .where(eq(authCredentials.id, credentialsId))
        .get();
      return credentials?.password_hash ?? null;
    },

    async setupCredentials(passwordHash) {
      const created = database
        .insert(authCredentials)
        .values({ id: credentialsId, password_hash: passwordHash })
        .onConflictDoNothing()
        .returning({ id: authCredentials.id })
        .get();
      return created !== undefined;
    },

    async isAdminConfigured() {
      const admin = database.select().from(profiles).where(eq(profiles.role, "admin")).get();
      return admin !== undefined;
    },

    async setupAdminProfile(name, passwordHash) {
      return database.transaction((transaction) => {
        if (transaction.select().from(profiles).get()) return false;
        insertProfile(transaction, { name, role: "admin" }, passwordHash);
        return true;
      });
    },

    async changePasswordHash(expectedHash, passwordHash, session) {
      return database.transaction((transaction) => {
        const updated = transaction
          .update(authCredentials)
          .set({ password_hash: passwordHash })
          .where(isCurrentPassword(expectedHash))
          .returning({ id: authCredentials.id })
          .get();
        if (!updated) return false;
        transaction.delete(authSessions).run();
        insertSession(transaction, session);
        return true;
      });
    },

    async reserveLoginAttempt(clientKey, now, windowMs, maxAttempts) {
      return database.transaction((transaction) => {
        transaction.delete(authLoginAttempts).where(lte(authLoginAttempts.reset_at, now)).run();
        const current = transaction
          .select()
          .from(authLoginAttempts)
          .where(eq(authLoginAttempts.client_key, clientKey))
          .get();
        const resetAt = current?.reset_at ?? now + windowMs;
        const failures = (current?.failures ?? 0) + 1;
        if (failures > maxAttempts) return { allowed: false, resetAt };

        transaction
          .insert(authLoginAttempts)
          .values({ client_key: clientKey, failures, reset_at: resetAt })
          .onConflictDoUpdate({ target: authLoginAttempts.client_key, set: { failures } })
          .run();
        return { allowed: true };
      });
    },

    async clearLoginFailures(clientKey) {
      database.delete(authLoginAttempts).where(eq(authLoginAttempts.client_key, clientKey)).run();
    },

    async createSession(session, passwordHash) {
      return database.transaction((transaction) => {
        const credentials = transaction
          .select()
          .from(authCredentials)
          .where(isCurrentPassword(passwordHash))
          .get();
        if (!credentials) return false;
        insertSession(transaction, session);
        return true;
      });
    },

    async getSession(sessionKey) {
      const session = database
        .select({
          activeAt: authSessions.active_at,
          createdAt: authSessions.created_at,
          sessionKey: authSessions.session_key,
          profileId: authSessions.profile_id,
          profileSelectionKey: authSessions.profile_selection_key,
        })
        .from(authSessions)
        .where(eq(authSessions.session_key, sessionKey))
        .get();
      return session ?? null;
    },

    async updateSessionActivity(sessionKey, activeAt) {
      database
        .update(authSessions)
        .set({ active_at: activeAt })
        .where(and(eq(authSessions.session_key, sessionKey), lt(authSessions.active_at, activeAt)))
        .run();
    },

    async deleteSession(sessionKey) {
      database.delete(authSessions).where(eq(authSessions.session_key, sessionKey)).run();
    },

    async deleteExpiredSessions(idleCutoff, absoluteCutoff) {
      database
        .delete(authSessions)
        .where(
          or(lt(authSessions.active_at, idleCutoff), lt(authSessions.created_at, absoluteCutoff)),
        )
        .run();
    },
  };
}
