import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Env } from "../../src/types.js";

interface SqliteStatement {
  get(...params: SqlParam[]): Record<string, unknown> | undefined;
  all(...params: SqlParam[]): Record<string, unknown>[];
  run(...params: SqlParam[]): { changes?: number | bigint; lastInsertRowid?: number | bigint };
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
}

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as {
  DatabaseSync: new (location: string) => SqliteDatabase;
};

const __dirname = dirname(fileURLToPath(import.meta.url));
const INIT_SQL = readFileSync(resolve(__dirname, "../../migrations/0001_init.sql"), "utf8");
const WATCHLIST_SQL = readFileSync(resolve(__dirname, "../../migrations/0002_watchlist.sql"), "utf8");
const WATCHLIST_TOPICS_SQL = readFileSync(
  resolve(__dirname, "../../migrations/0003_watchlist_topics.sql"),
  "utf8"
);
const INTEL_SQL = readFileSync(resolve(__dirname, "../../migrations/0004_intel.sql"), "utf8");
const INTEL_V2_SQL = readFileSync(resolve(__dirname, "../../migrations/0005_intel_v2.sql"), "utf8");
const INTEL_SYN_SQL = readFileSync(
  resolve(__dirname, "../../migrations/0006_intel_synthesis.sql"),
  "utf8"
);
const CYBER_SQL = readFileSync(
  resolve(__dirname, "../../migrations/0007_cyber_class.sql"),
  "utf8"
);

type SqlParam = string | number | null | Uint8Array;

function normalizeParams(params: unknown[]): SqlParam[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === "boolean") return p ? 1 : 0;
    return p as SqlParam;
  });
}

class LocalD1PreparedStatement {
  private params: SqlParam[] = [];

  constructor(
    private readonly db: SqliteDatabase,
    private readonly sql: string
  ) {}

  bind(...values: unknown[]): LocalD1PreparedStatement {
    this.params = normalizeParams(values);
    return this;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...this.params) as T[];
    return {
      results: rows,
      success: true,
      meta: {
        duration: 0,
        size_after: 0,
        rows_read: rows.length,
        rows_written: 0,
        last_row_id: 0,
        changed_db: false,
        changes: 0,
      },
    };
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.params);
    return {
      results: [],
      success: true,
      meta: {
        duration: 0,
        size_after: 0,
        rows_read: 0,
        rows_written: Number(info.changes ?? 0),
        last_row_id: Number(info.lastInsertRowid ?? 0),
        changed_db: Number(info.changes ?? 0) > 0,
        changes: Number(info.changes ?? 0),
      },
    };
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const res = await this.all<Record<string, unknown>>();
    return res.results.map((r) => Object.values(r) as T);
  }
}

export function createTestD1(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(INIT_SQL);
  sqlite.exec(WATCHLIST_SQL);
  sqlite.exec(WATCHLIST_TOPICS_SQL);
  sqlite.exec(INTEL_SQL);
  sqlite.exec(INTEL_V2_SQL);
  sqlite.exec(INTEL_SYN_SQL);
  sqlite.exec(CYBER_SQL);

  const d1 = {
    prepare(sql: string) {
      return new LocalD1PreparedStatement(sqlite, sql);
    },
    async batch<T = unknown>(statements: LocalD1PreparedStatement[]): Promise<D1Result<T>[]> {
      const results: D1Result<T>[] = [];
      for (const stmt of statements) {
        results.push(await stmt.run<T>());
      }
      return results;
    },
    async exec(sql: string): Promise<D1ExecResult> {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
    async dump(): Promise<ArrayBuffer> {
      return new ArrayBuffer(0);
    },
  };

  return d1 as unknown as D1Database;
}

export function createTestEnv(db: D1Database, overrides: Partial<Env> = {}): Env {
  return {
    DB: db,
    API_TOKEN: "test-api-token",
    COOKIE_SECRET: "test-cookie-secret",
    SITE_BASE_URL: "https://papers.example.com",
    WORKER_BASE_URL: "https://worker.example.workers.dev",
    FEISHU_APP_ID: "cli_test_app",
    FEISHU_APP_SECRET: "test_app_secret",
    FEISHU_CHAT_ID: "oc_test_chat",
    FEISHU_VERIFICATION_TOKEN: "test_verify_token",
    FEISHU_BITABLE_APP_TOKEN: "app_bitable_1",
    BITABLE_PAPERS_TABLE_ID: "tbl_papers",
    BITABLE_USERS_TABLE_ID: "tbl_users",
    BITABLE_INTERESTS_TABLE_ID: "tbl_interests",
    BITABLE_WATCHLIST_TABLE_ID: "tbl_watchlist",
    GITHUB_TOKEN: "ghp_test_token",
    GITHUB_REPO: "owner/ai-papers",
    ...overrides,
  };
}
