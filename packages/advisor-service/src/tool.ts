import { defineTool, type Tool, type ToolInvocation } from "@microsoft/copilot-sdk";
import type {
  AdvisorContext,
  AdvisorProfileId,
} from "./types.js";
import { AdvisorService } from "./advisor-service.js";
import { ADVISOR_CONSULTATION_POLICY } from "./policy.js";

export interface ConsultAdvisorToolArgs {
  question?: string;
  contextMode?: "curated" | "full_conversation";
  currentDecision?: string;
  alternatives?: string[];
  profile?: AdvisorProfileId | string;
}

export interface ConsultAdvisorToolOptions {
  /** The host must supply the current, authorized Worker context for each invocation. */
  getContext: (args: ConsultAdvisorToolArgs, invocation: ToolInvocation) => AdvisorContext | undefined | Promise<AdvisorContext | undefined>;
  /** Required when contextMode is full_conversation; returns the original host-authorized transcript. */
  getConversation?: (invocation: ToolInvocation) => import("./types.js").AdvisorConversationMessage[] | Promise<import("./types.js").AdvisorConversationMessage[]>;
  /** Actual Worker model ID, used to enforce the configured model-pair allowlist. */
  getWorkerModel: (invocation: ToolInvocation) => string;
  /** Resolve the host's Run trace ID from the invoking Worker session/tool context. */
  getTraceId?: (invocation: ToolInvocation) => string | undefined;
  /** Resolve the host's current Worker turn ID for this invocation. */
  getTurnId?: (invocation: ToolInvocation) => string | undefined;
  /** Return a stable Run identifier to enforce the service's per-Run budget. */
  getBudgetKey?: (invocation: ToolInvocation) => string | undefined;
  defaultProfile?: AdvisorProfileId | string;
  timeoutMs?: number;
}

export function createConsultAdvisorTool(
  service: AdvisorService,
  options: ConsultAdvisorToolOptions,
): Tool<ConsultAdvisorToolArgs> {
  return defineTool<ConsultAdvisorToolArgs>("consult_advisor", {
    title: "Consult an independent expert",
    description: [
      "Consult a senior independent advisor when facing a consequential architecture, security, domain or engineering decision.",
      "Use this during execution when important uncertainty, competing approaches or material risk appears.",
      "The advisor receives the current authorized task context and returns a structured recommendation. You remain responsible for deciding whether to adopt it.",
      "Do not call for routine work or repeat a consultation without materially new evidence.",
      ADVISOR_CONSULTATION_POLICY,
    ].join(" "),
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        question: { type: "string", description: "The specific decision or uncertainty that needs expert judgment." },
        currentDecision: { type: "string", description: "Your current decision or leading proposal, if any." },
        alternatives: { type: "array", items: { type: "string" }, description: "Alternatives already considered." },
        contextMode: { type: "string", enum: ["curated", "full_conversation"], description: "Use the curated context or the full original host-authorized conversation." },
        profile: {
          type: "string",
          description: "Optional expert profile ID, including application-defined profiles.",
        },
      },
      required: [],
    },
    handler: async (args, invocation) => {
      const context = await options.getContext(args, invocation);
      const contextMode = args.contextMode ?? "curated";
      const conversation = contextMode === "full_conversation"
        ? await options.getConversation?.(invocation)
        : undefined;
      const result = await service.consult({
        question: args.question,
        contextMode,
        conversation,
        workerModel: options.getWorkerModel(invocation),
        traceId: options.getTraceId?.(invocation),
        turnId: options.getTurnId?.(invocation),
        toolCallId: invocation.toolCallId,
        workerSessionId: invocation.sessionId,
        ...(invocation.agentId ? { workerAgentId: invocation.agentId } : {}),
        currentDecision: args.currentDecision,
        alternatives: args.alternatives,
        context,
        profile: args.profile ?? options.defaultProfile,
        budgetKey: options.getBudgetKey?.(invocation),
        timeoutMs: options.timeoutMs,
        signal: invocation.signal,
      });
      return result;
    },
  });
}
