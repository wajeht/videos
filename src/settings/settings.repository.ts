import { and, eq } from "drizzle-orm";

import type { DatabaseConnection } from "../db/db.js";
import { profileSettings } from "../db/schema.js";

export interface SettingsRepository {
  getValue(key: string): Promise<string>;
  setValue(key: string, value: string): Promise<void>;
}

export function createSettingsRepository(
  database: DatabaseConnection,
  profileId: string,
): SettingsRepository {
  const isSetting = (key: string) =>
    and(eq(profileSettings.profile_id, profileId), eq(profileSettings.key, key));

  return {
    async getValue(key) {
      const row = database
        .select({ value: profileSettings.value })
        .from(profileSettings)
        .where(isSetting(key))
        .get();
      if (!row) throw new Error(`Missing setting: ${key}`);
      return row.value;
    },

    async setValue(key, value) {
      const updated = database
        .update(profileSettings)
        .set({ value, updated_at: new Date().toISOString() })
        .where(isSetting(key))
        .returning({ key: profileSettings.key })
        .get();
      if (!updated) throw new Error(`Missing setting: ${key}`);
    },
  };
}
