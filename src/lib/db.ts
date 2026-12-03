import "server-only";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { env } from "./config";
import { SCHEMA } from "./schema";

declare global {
  var __db: DatabaseSync | undefined;
}

export function db(): DatabaseSync {
  if (!globalThis.__db) {
    const file = path.resolve(env.databasePath());
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const conn = new DatabaseSync(file);
    conn.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    conn.exec(SCHEMA);
    globalThis.__db = conn;
  }
  return globalThis.__db;
}

export function tx<T>(fn: () => T): T {
  const c = db();
  c.exec("BEGIN");
  try {
    const r = fn();
    c.exec("COMMIT");
    return r;
  } catch (e) {
    c.exec("ROLLBACK");
    throw e;
  }
}
