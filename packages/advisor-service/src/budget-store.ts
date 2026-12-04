import { createRequire } from "node:module";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

const require = createRequire(import.meta.url);

export interface AdvisorBudgetReservation {
  used: number;
  limit: number;
}

function validateNanoAiu(amount: number): void {
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Nano-AIU amount must be non-negative.");
}

function validateReservation(budgetKey: string, limit: number): void {
  if (!budgetKey.trim()) throw new Error("budgetKey must not be empty.");
  if (!Number.isInteger(limit) || limit < 1) throw new Error("budget limit must be a positive integer.");
}

/**
 * Implementations must reserve atomically across concurrent callers.
 * Reservations count attempts, including failed consultations, to prevent retry-based budget bypass.
 */
export interface AdvisorBudgetStore {
  reserve(budgetKey: string, limit: number): Promise<AdvisorBudgetReservation>;
  getUsage(budgetKey: string): Promise<number>;
  reset(budgetKey: string): Promise<void>;
  getNanoAiuUsage(budgetKey: string): Promise<number>;
  recordNanoAiu(budgetKey: string, amount: number): Promise<void>;
}

/** Process-local default. Use SqliteAdvisorBudgetStore or a host-owned store across processes. */
export class InMemoryAdvisorBudgetStore implements AdvisorBudgetStore {
  private readonly counts = new Map<string, number>();
  private readonly nanoAiu = new Map<string, number>();

  async reserve(budgetKey: string, limit: number): Promise<AdvisorBudgetReservation> {
    validateReservation(budgetKey, limit);
    const used = this.counts.get(budgetKey) ?? 0;
    if (used >= limit) throw new AdvisorBudgetExceededError(budgetKey, limit, used);
    const next = used + 1;
    this.counts.set(budgetKey, next);
    return { used: next, limit };
  }

  async getUsage(budgetKey: string): Promise<number> {
    return this.counts.get(budgetKey) ?? 0;
  }

  async reset(budgetKey: string): Promise<void> {
    this.counts.delete(budgetKey);
    this.nanoAiu.delete(budgetKey);
  }

  async getNanoAiuUsage(budgetKey: string): Promise<number> {
    return this.nanoAiu.get(budgetKey) ?? 0;
  }

  async recordNanoAiu(budgetKey: string, amount: number): Promise<void> {
    validateNanoAiu(amount);
    this.nanoAiu.set(budgetKey, (this.nanoAiu.get(budgetKey) ?? 0) + amount);
  }
}

/**
 * Durable, cross-process budget counter backed by Node's built-in SQLite.
 * Use a local filesystem on one host; use a distributed AdvisorBudgetStore across hosts.
 */
export class SqliteAdvisorBudgetStore implements AdvisorBudgetStore {
  private readonly db: DatabaseSyncType;

  constructor(databasePath: string, options: { busyTimeoutMs?: number } = {}) {
    if (!databasePath.trim()) throw new Error("databasePath must not be empty.");
    if (databasePath !== ":memory:") mkdirSync(dirname(resolve(databasePath)), { recursive: true, mode: 0o700 });
    const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");
    this.db = new DatabaseSync(databasePath);
    const busyTimeoutMs = options.busyTimeoutMs ?? 5000;
    if (!Number.isInteger(busyTimeoutMs) || busyTimeoutMs < 0 || busyTimeoutMs > 30_000) {
      throw new Error("busyTimeoutMs must be an integer between 0 and 30000.");
    }
    this.db.exec("PRAGMA journal_mode=WAL;");
    this.db.exec("PRAGMA busy_timeout=" + busyTimeoutMs + ";");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS advisor_consultation_budgets (
        budget_key TEXT PRIMARY KEY,
        used INTEGER NOT NULL CHECK (used >= 0),
        total_nano_aiu REAL NOT NULL DEFAULT 0 CHECK (total_nano_aiu >= 0),
        updated_at TEXT NOT NULL
      )
    `);
    const columns = new Set((this.db.prepare("PRAGMA table_info(advisor_consultation_budgets)").all() as Array<{ name?: unknown }>).map((row) => String(row.name ?? "")));
    if (!columns.has("total_nano_aiu")) this.db.exec("ALTER TABLE advisor_consultation_budgets ADD COLUMN total_nano_aiu REAL NOT NULL DEFAULT 0");
    if (databasePath !== ":memory:") { try { chmodSync(databasePath, 0o600); } catch { /* platform-dependent */ } }
  }

  async reserve(budgetKey: string, limit: number): Promise<AdvisorBudgetReservation> {
    validateReservation(budgetKey, limit);
    const now = new Date().toISOString();
    const row = this.db.prepare(`
      INSERT INTO advisor_consultation_budgets (budget_key, used, updated_at)
      VALUES (?, 1, ?)
      ON CONFLICT(budget_key) DO UPDATE SET
        used = advisor_consultation_budgets.used + 1,
        updated_at = excluded.updated_at
      WHERE advisor_consultation_budgets.used < ?
      RETURNING used
    `).get(budgetKey, now, limit) as { used: number } | undefined;

    if (!row) {
      const current = await this.getUsage(budgetKey);
      throw new AdvisorBudgetExceededError(budgetKey, limit, current);
    }
    return { used: row.used, limit };
  }

  async getUsage(budgetKey: string): Promise<number> {
    const row = this.db.prepare(
      "SELECT used FROM advisor_consultation_budgets WHERE budget_key = ?",
    ).get(budgetKey) as { used: number } | undefined;
    return row?.used ?? 0;
  }

  async reset(budgetKey: string): Promise<void> {
    this.db.prepare("DELETE FROM advisor_consultation_budgets WHERE budget_key = ?").run(budgetKey);
  }

  async getNanoAiuUsage(budgetKey: string): Promise<number> {
    const row = this.db.prepare("SELECT total_nano_aiu FROM advisor_consultation_budgets WHERE budget_key = ?").get(budgetKey) as { total_nano_aiu: number } | undefined;
    return row?.total_nano_aiu ?? 0;
  }

  async recordNanoAiu(budgetKey: string, amount: number): Promise<void> {
    validateNanoAiu(amount);
    this.db.prepare("UPDATE advisor_consultation_budgets SET total_nano_aiu = total_nano_aiu + ?, updated_at = ? WHERE budget_key = ?")
      .run(amount, new Date().toISOString(), budgetKey);
  }

  close(): void {
    this.db.close();
  }
}

export class AdvisorBudgetExceededError extends Error {
  constructor(
    readonly budgetKey: string,
    readonly limit: number,
    readonly used: number,
  ) {
    super(`Advisor consultation budget exceeded for '${budgetKey}' (used ${used}, limit ${limit}).`);
    this.name = "AdvisorBudgetExceededError";
  }
}

