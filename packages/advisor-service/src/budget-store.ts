import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

const require = createRequire(import.meta.url);

export interface AdvisorBudgetReservation {
  used: number;
  limit: number;
}

/**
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
}

/** Process-local default. Use SqliteAdvisorBudgetStore or a host-owned store across processes. */
export class InMemoryAdvisorBudgetStore implements AdvisorBudgetStore {
  private readonly counts = new Map<string, number>();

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
  }
}

/**
 * Durable, cross-process budget counter backed by Node's built-in SQLite.
 * Use a local filesystem on one host; use a distributed AdvisorBudgetStore across hosts.
 */
export class SqliteAdvisorBudgetStore implements AdvisorBudgetStore {
  private readonly db: DatabaseSyncType;

  constructor(databasePath: string) {
    const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");
    this.db = new DatabaseSync(databasePath);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS advisor_consultation_budgets (
        budget_key TEXT PRIMARY KEY,
        used INTEGER NOT NULL CHECK (used >= 0),
        updated_at TEXT NOT NULL
      )
    `);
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

