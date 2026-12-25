import type { Database, SQLQueryBindings } from "bun:sqlite";
import { createRequire } from "node:module";

import knex, { type Knex } from "knex";

const BetterSqlite3Client: typeof knex.Client = createRequire(import.meta.url)(
  "knex/lib/dialects/better-sqlite3/index.js",
);

/** Runs Knex on the Drizzle connection until every repository uses Drizzle. */
export function createKnex(sqlite: Database): Knex {
  class BunSqliteClient extends BetterSqlite3Client {
    _driver() {
      return null;
    }
    async acquireRawConnection() {
      return {
        prepare(sql: string) {
          const statement = sqlite.prepare(sql);
          return {
            reader: statement.columnNames.length > 0,
            all: (bindings: SQLQueryBindings[]) => statement.all(...bindings),
            run: (bindings: SQLQueryBindings[]) => statement.run(...bindings),
          };
        },
        close() {},
      };
    }
  }
  return knex({
    client: BunSqliteClient,
    connection: {},
    useNullAsDefault: true,
    pool: { min: 0, max: 1 },
  });
}
