import { defineTool, type Tool } from "@microsoft/copilot-sdk";
import type {
  AdvisorContext,
  AdvisorConsultationResult,
  AdvisorProfileId,
} from "./types.js";
import { AdvisorService } from "./advisor-service.js";
import { ADVISOR_CONSULTATION_POLICY } from "./policy.js";

export interface ConsultAdvisorToolArgs {
  question: string;
  currentDecision?: string;
  alternatives?: string[];
  profile?: AdvisorProfileId | string;
}

export interface ConsultAdvisorToolOptions {
  /** The host must supply the current, authorized Worker context for each invocation. */
  getContext: (args: ConsultAdvisorToolArgs) => AdvisorContext | Promise<AdvisorContext>;
  /** Return a stable Run identifier to enforce the service's per-Run budget. */
  getBudgetKey?: () => string | undefined;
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
        profile: {
          type: "string",
          description: "Optional expert profile ID, including application-defined profiles.",
        },
      },
      required: ["question"],
    },
    handler: async (args) => {
      const context = await options.getContext(args);
      const result: AdvisorConsultationResult = await service.consult({
        question: args.question,
        currentDecision: args.currentDecision,
        alternatives: args.alternatives,
        context,
        profile: args.profile ?? options.defaultProfile,
        budgetKey: options.getBudgetKey?.(),
        timeoutMs: options.timeoutMs,
      });
      return result;
    },
  });
}
