import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { AdvisorBudgetExceededError } from "./budget-store.js";
import { AdvisorProfileError } from "./profiles.js";
import { AdvisorModelPolicyError } from "./advisor-service.js";
import { AdvisorContextError } from "./context.js";
import type { AdvisorContext, AdvisorConsultationRequest } from "./types.js";
import type { AdvisorService } from "./advisor-service.js";

export interface AdvisorHttpServerOptions {
  /** Required host-owned authentication/authorization check. */
  authorize: (request: IncomingMessage) => boolean | Promise<boolean>;
  maxBodyBytes?: number;
  /**
   * Derive a stable quota key from authenticated caller identity and host-validated Run metadata.
   * Never trust a budget key supplied directly by the HTTP client.
   */
  getBudgetKey: (
    request: IncomingMessage,
    body: Readonly<Record<string, unknown>>,
  ) => string | undefined | Promise<string | undefined>;
}

class HttpInputError extends Error {}
class BodyTooLargeError extends Error {}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  if (response.headersSent || response.destroyed) return;
  const body = JSON.stringify(value);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
  });
  response.end(body);
}

function readJsonBody(request: IncomingMessage, maxBytes: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const onData = (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > maxBytes) {
        request.removeListener("data", onData);
        request.resume();
        fail(new BodyTooLargeError("Request body exceeds the configured limit."));
        return;
      }
      chunks.push(buffer);
    };

    request.on("data", onData);
    request.once("error", (error) => fail(error));
    request.once("aborted", () => fail(new Error("Request was aborted.")));
    request.once("end", () => {
      if (settled) return;
      settled = true;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpInputError("Request body must contain valid JSON."));
      }
    });
  });
}

function toConsultationRequest(value: unknown, signal: AbortSignal, budgetKey?: string): AdvisorConsultationRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpInputError("Request body must be a JSON object.");
  }
  const body = value as Record<string, unknown>;
  if (body.question !== undefined && (typeof body.question !== "string" || !body.question.trim())) {
    throw new HttpInputError("question must be a non-empty string when supplied.");
  }
  if (body.contextMode !== undefined && body.contextMode !== "curated" && body.contextMode !== "full_conversation") {
    throw new HttpInputError("contextMode must be curated or full_conversation.");
  }
  const contextMode: "curated" | "full_conversation" =
    (body.contextMode as "curated" | "full_conversation" | undefined)
      ?? (body.conversation ? "full_conversation" : "curated");
  if (contextMode === "curated" && (!body.context || typeof body.context !== "object" || Array.isArray(body.context))) {
    throw new HttpInputError("curated context mode requires a context object.");
  }
  if (contextMode === "full_conversation" && (!Array.isArray(body.conversation) || body.conversation.length === 0)) {
    throw new HttpInputError("full_conversation mode requires conversation messages.");
  }
  if (typeof body.workerModel !== "string" || !body.workerModel.trim()) throw new HttpInputError("workerModel is required.");
  if (body.alternatives !== undefined
    && (!Array.isArray(body.alternatives) || body.alternatives.some((item) => typeof item !== "string"))) {
    throw new HttpInputError("alternatives must be an array of strings.");
  }
  if (body.timeoutMs !== undefined
    && (typeof body.timeoutMs !== "number" || !Number.isInteger(body.timeoutMs) || body.timeoutMs < 1)) {
    throw new HttpInputError("timeoutMs must be a positive integer.");
  }
  for (const key of ["currentDecision", "profile", "traceId", "turnId"] as const) {
    if (body[key] !== undefined && typeof body[key] !== "string") {
      throw new HttpInputError(`${key} must be a string.`);
    }
    if (body[key] !== undefined && !(body[key] as string).trim()) {
      throw new HttpInputError(`${key} must not be empty.`);
    }
  }

  return {
    question: body.question as string | undefined,
    contextMode,
    conversation: body.conversation as AdvisorConsultationRequest["conversation"],
    workerModel: body.workerModel as string | undefined,
    traceId: typeof body.traceId === "string" ? body.traceId : undefined,
    turnId: typeof body.turnId === "string" ? body.turnId : undefined,
    currentDecision: body.currentDecision as string | undefined,
    alternatives: body.alternatives as string[] | undefined,
    context: body.context as AdvisorContext | undefined,
    profile: body.profile as string | undefined,
    budgetKey,
    timeoutMs: body.timeoutMs as number | undefined,
    signal,
  };
}

/** Creates a Node HTTP server around AdvisorService; authentication remains host-owned. */
export function createAdvisorHttpServer(
  service: AdvisorService,
  options: AdvisorHttpServerOptions,
): Server {
  const maxBodyBytes = options.maxBodyBytes ?? 1_000_000;
  if (!Number.isInteger(maxBodyBytes) || maxBodyBytes < 1) {
    throw new Error("maxBodyBytes must be a positive integer.");
  }

  return createServer(async (request, response) => {
    const pathname = new URL(request.url ?? "/", "http://advisor.local").pathname;

    if (request.method === "GET" && pathname === "/health") {
      sendJson(response, 200, { status: "ok" });
      return;
    }
    if (request.method !== "POST" || pathname !== "/v1/consult") {
      sendJson(response, 404, { error: "not_found" });
      return;
    }

    let authorized = false;
    try {
      authorized = await options.authorize(request);
    } catch {
      authorized = false;
    }
    if (!authorized) {
      sendJson(response, 401, { error: "unauthorized" });
      return;
    }

    const contentType = request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
    if (contentType !== "application/json") {
      sendJson(response, 415, { error: "content_type_must_be_application_json" });
      return;
    }
    const declaredLength = Number(request.headers["content-length"] ?? 0);
    if (Number.isFinite(declaredLength) && declaredLength > maxBodyBytes) {
      sendJson(response, 413, { error: "request_too_large" });
      return;
    }

    const controller = new AbortController();
    const abortOnDisconnect = () => {
      if (!response.writableEnded) controller.abort(new Error("Worker disconnected."));
    };
    request.once("aborted", abortOnDisconnect);
    response.once("close", abortOnDisconnect);

    try {
      const body = await readJsonBody(request, maxBodyBytes);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new HttpInputError("Request body must be a JSON object.");
      }
      const budgetKey = await options.getBudgetKey?.(request, body as Record<string, unknown>);
      const consultation = toConsultationRequest(body, controller.signal, budgetKey);
      const result = await service.consult(consultation);
      if (result.status === "budget_exhausted") {
        sendJson(response, 429, result);
      } else {
        sendJson(response, 200, result);
      }
    } catch (error) {
      if (controller.signal.aborted || response.destroyed) return;
      if (error instanceof BodyTooLargeError) {
        sendJson(response, 413, { error: "request_too_large" });
      } else if (error instanceof HttpInputError || error instanceof AdvisorContextError || error instanceof AdvisorProfileError || error instanceof AdvisorModelPolicyError) {
        sendJson(response, 400, { error: "invalid_request", message: error.message });
      } else if (error instanceof AdvisorBudgetExceededError) {
        sendJson(response, 429, { error: "consultation_budget_exceeded", message: "The consultation limit for this Run has been reached." });
      } else {
        sendJson(response, 502, { error: "advisor_unavailable" });
      }
    } finally {
      request.removeListener("aborted", abortOnDisconnect);
      response.removeListener("close", abortOnDisconnect);
    }
  });
}
