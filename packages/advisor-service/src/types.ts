import type { AdvisorBudgetStore } from "./budget-store.js";

export type AdvisorRecommendation = "accept" | "reject" | "revise" | "insufficient_information";
export type AdvisorSeverity = "critical" | "high" | "medium" | "low";
export type AdvisorReasoningEffort = "low" | "medium" | "high" | "xhigh" | "max";

export type AdvisorProfileId =
  | "architect"
  | "security"
  | "domain"
  | "engineering"
  | "critical-reviewer";

export interface AdvisorProfile {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  model?: string;
  reasoningEffort?: AdvisorReasoningEffort;
}

export interface AdvisorEvidence {
  id: string;
  content: string;
  source?: string;
  uri?: string;
  confidence?: number;
  observedAt?: string;
}

export interface AdvisorConversationMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  timestamp?: string;
  source?: string;
}

export interface AdvisorContext {
  objective: string;
  currentTask: string;
  /** Relevant conversation history, selected by the Worker host. */
  conversationContext?: string;
  /** Evidence must already have passed the host application's authorization checks. */
  evidence?: readonly AdvisorEvidence[];
  constraints?: readonly string[];
  previousConsultations?: readonly string[];
}

export interface AdvisorConsultationRequest {
  /** Optional focus. In full_conversation mode the Advisor can identify the decision itself. */
  question?: string;
  contextMode?: "curated" | "full_conversation";
  /** Original, host-authorized messages; never scraped by this package. */
  conversation?: readonly AdvisorConversationMessage[];
  workerModel?: string;
  traceId?: string;
  turnId?: string;
  /** Copilot SDK tool-call identity, when invoked through the custom-tool adapter. */
  toolCallId?: string;
  /** Copilot SDK Worker session identity; distinct from the Advisor session ID. */
  workerSessionId?: string;
  /** Copilot SDK sub-agent identity, when the caller is attributed to one. */
  workerAgentId?: string;
  currentDecision?: string;
  alternatives?: readonly string[];
  context?: AdvisorContext;
  profile?: AdvisorProfileId | string;
  /** Stable, host-owned Run identifier used by the configured budget store. */
  budgetKey?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface AdvisorUsageCall {
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  /** Provider-reported Copilot charge in nano-AI units; not a currency amount. */
  totalNanoAiu?: number;
  /** Copilot premium-request multiplier. This is not a currency amount. */
  premiumRequestMultiplier?: number;
  /** Provider billing availability, when reported by the SDK. */
  aiCreditsStatus?: string;
}

export interface AdvisorUsageSummary {
  callCount: number;
  calls: readonly AdvisorUsageCall[];
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  totalPremiumRequestCost?: number;
  /** Provider-reported nano-AIU subtotal/total; completeness is expressed separately. */
  totalNanoAiu?: number;
  aiCreditsStatus?: "complete" | "partial" | "unavailable";
  /** AI-credit USD equivalent, populated only for complete session accounting. Not an invoice amount. */
  aiCreditUsdEquivalent?: number;
  usageSource?: "session_rpc" | "per_call_events";
}

export interface AdvisorFinding {
  severity: AdvisorSeverity;
  issue: string;
  evidence: string[];
  impact: string;
  recommendation: string;
}

export interface AdvisorResponse {
  recommendation: AdvisorRecommendation;
  executiveSummary: string;
  findings: AdvisorFinding[];
  alternatives: string[];
  assumptions: string[];
  unresolvedQuestions: string[];
  confidence: number;
}

export type AdvisorUnavailableReason =
  | "redacted"
  | "provider_refusal"
  | "unstructured_response"
  | "upstream_unavailable"
  | "aborted";

export interface AdvisorUnavailableResult {
  status: "advice_unavailable";
  consultationId: string;
  profileId: string;
  profileName: string;
  model: string;
  durationMs: number;
  reason: AdvisorUnavailableReason;
  usage: AdvisorUsageSummary;
  metadata: Record<string, unknown>;
}

export interface AdvisorBudgetExhaustedResult {
  status: "budget_exhausted";
  consultationId: string;
  reason: "consultation_count" | "provider_cost";
  usage: AdvisorUsageSummary;
  metadata: Record<string, unknown>;
}

export type AdvisorConsultationOutcome =
  | AdvisorConsultationResult
  | AdvisorUnavailableResult
  | AdvisorBudgetExhaustedResult;

export interface AdvisorConsultationResult {
  status: "completed";
  consultationId: string;
  profileId: string;
  profileName: string;
  model: string;
  durationMs: number;
  usage: AdvisorUsageSummary;
  response: AdvisorResponse;
}

export interface AdvisorConsultationEvent {
  type: "started" | "completed" | "failed" | "aborted";
  consultationId: string;
  /** Stable Run correlation ID; generated once when the caller does not supply one. */
  traceId: string;
  turnId?: string;
  toolCallId?: string;
  workerSessionId?: string;
  workerAgentId?: string;
  workerModel: string;
  profileId: string;
  model: string;
  sessionId?: string;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  outcome?: "completed" | "advice_unavailable";
  reason?: AdvisorUnavailableReason;
  usage?: AdvisorUsageSummary;
  error?: string;
}

export interface AdvisorServiceOptions {
  /** Explicit model used by all Advisor sessions. "auto" is intentionally forbidden. */
  advisorModel?: string;
  /** Exact approved Worker/Advisor model combinations. */
  modelPairs?: readonly { workerModel: string; advisorModel: string }[];
  defaultReasoningEffort?: AdvisorReasoningEffort;
  defaultTimeoutMs?: number;
  maxContextChars?: number;
  maxConsultationsPerRun?: number;
  maxNanoAiuPerRun?: number;
  maxConversationMessages?: number;
  /** Supply SQLite or a host-owned distributed store for cross-process Run budgets. */
  budgetStore?: AdvisorBudgetStore;
  profiles?: readonly AdvisorProfile[];
  /** Optional event sink. Failures in the sink never fail a consultation. */
  onEvent?: (event: AdvisorConsultationEvent) => void | Promise<void>;
  /** Optional Provider/host classifier for explicit redaction or refusal markers. */
  classifyUnavailableResponse?: (message: unknown) => AdvisorUnavailableReason | undefined;
  /** Provider-neutral trace sink; adapt directly to AgentTraceRecorder.record(). */
  onTraceEvent?: (event: AdvisorTraceEvent) => unknown | Promise<unknown>;
  /** Test seam / host-owned client factory. Injected clients are not stopped unless stopClientOnClose is true. */
  createClient?: () => import("@microsoft/copilot-sdk").CopilotClient;
  stopClientOnClose?: boolean;
}


export interface AdvisorTraceEvent {
  id: string;
  timestamp: string;
  traceId: string;
  turnId?: string;
  category: "advisor";
  type: string;
  status?: string;
  durationMs?: number;
  provider: "copilot";
  model?: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    cachedInputTokens?: number;
    cacheWriteTokens?: number;
    reasoningTokens?: number;
    modelCalls: number;
    premiumRequestCost?: number;
    totalNanoAiu?: number;
    /** Source of the aggregate AI-credit accounting, separate from per-call token events. */
    costSource?: "provider-event" | "session-rpc";
    aiCreditsStatus?: "complete" | "partial" | "unavailable";
    aiCreditUsdEquivalent?: number;
    source: "provider-event" | "session-rpc";
    byModel?: Record<string, {
      inputTokens?: number;
      outputTokens?: number;
      reasoningTokens?: number;
      premiumRequestCost?: number;
      totalNanoAiu?: number;
    }>;
  };
  data: Record<string, unknown>;
}
