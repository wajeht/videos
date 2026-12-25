import { Database as SqliteDatabase } from "bun:sqlite";
import fs from "node:fs/promises";
import path from "node:path";

import { drizzle, type BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type { Knex } from "knex";

import type { Configuration } from "../config.js";
import type { Logger } from "../logger.js";
import { createKnex } from "./knex.js";

export type DatabaseConnection = BunSQLiteDatabase;
/** A connection or an open transaction. Transactions are synchronous, so they never await. */
export type DatabaseExecutor = BaseSQLiteDatabase<"sync", void>;

export interface Database {
  sqlite: SqliteDatabase;
  orm: DatabaseConnection;
  connection: Knex;
  close(): Promise<void>;
}

const migrationsFolder = path.join(import.meta.dir, "migrations");

function openSqlite(filename: string): SqliteDatabase {
  const sqlite = new SqliteDatabase(filename);
  sqlite.run("PRAGMA foreign_keys = ON");
  if (filename !== ":memory:") sqlite.run("PRAGMA journal_mode = WAL");
  sqlite.run("PRAGMA synchronous = NORMAL");
  sqlite.run("PRAGMA busy_timeout = 30000");
  sqlite.run("PRAGMA cache_size = -32000");
  sqlite.run("PRAGMA temp_store = MEMORY");
  return sqlite;
}

export async function createDatabase(
  configuration: Configuration,
  logger: Logger,
): Promise<Database> {
  const { filename } = configuration.database;
  if (filename !== ":memory:") await fs.mkdir(path.dirname(filename), { recursive: true });

  const sqlite = openSqlite(filename);
  const orm = drizzle(sqlite);
  migrate(orm, { migrationsFolder });
  logger.info("Database ready");

  const connection = createKnex(sqlite);
  return {
    sqlite,
    orm,
    connection,
    async close() {
      await connection.destroy();
      sqlite.close();
    },
  };
}
