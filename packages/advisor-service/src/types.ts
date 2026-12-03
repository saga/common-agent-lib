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
  question: string;
  currentDecision?: string;
  alternatives?: readonly string[];
  context: AdvisorContext;
  profile?: AdvisorProfileId | string;
  /** Shared key used to enforce a per-Run consultation limit. */
  budgetKey?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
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

export interface AdvisorConsultationResult {
  consultationId: string;
  profileId: string;
  profileName: string;
  model: string;
  durationMs: number;
  response: AdvisorResponse;
}

export interface AdvisorConsultationEvent {
  type: "started" | "completed" | "failed";
  consultationId: string;
  profileId: string;
  model?: string;
  durationMs?: number;
  error?: string;
}

export interface AdvisorServiceOptions {
  defaultModel?: string;
  defaultReasoningEffort?: AdvisorReasoningEffort;
  defaultTimeoutMs?: number;
  maxContextChars?: number;
  maxConsultationsPerRun?: number;
  profiles?: readonly AdvisorProfile[];
  /** Optional event sink. Failures in the sink never fail a consultation. */
  onEvent?: (event: AdvisorConsultationEvent) => void | Promise<void>;
  /** Test seam / host-owned client factory. Injected clients are not stopped unless stopClientOnClose is true. */
  createClient?: () => import("@microsoft/copilot-sdk").CopilotClient;
  stopClientOnClose?: boolean;
}
