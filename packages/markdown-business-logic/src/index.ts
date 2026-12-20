/**
 * 独立的业务逻辑规格 Markdown 解析与校验。
 *
 * 本包只负责把可读的 Markdown 转成稳定结构并检查结构完整性；
 * 不执行业务逻辑、不推断规则真伪，也不依赖任何 Agent Runtime 或 Workflow 包。
 */

export type BusinessLogicBlockType =
  | 'process'
  | 'rule'
  | 'calculation'
  | 'state'
  | 'entity'
  | 'scenario';

export type BusinessLogicStatus =
  | 'observed'
  | 'documented'
  | 'inferred'
  | 'confirmed'
  | 'conflict'
  | 'unknown';

export type BusinessLogicEvidenceKind = 'source' | 'document' | 'data' | 'other';

/** 指向原始代码、现存文档或数据定义的证据引用。 */
export interface BusinessLogicEvidence {
  kind: BusinessLogicEvidenceKind;
  reference: string;
  line?: number;
}

/** 一段业务逻辑规格；正文保留原始 Markdown，不尝试解释自然语言或公式。 */
export interface BusinessLogicBlock {
  id: string;
  type: BusinessLogicBlockType;
  title: string;
  objective?: string;
  domain?: string;
  status: BusinessLogicStatus;
  body: string;
  evidence: BusinessLogicEvidence[];
  line?: number;
}

/** 一个业务逻辑规格文件的结构化表示。 */
export interface BusinessLogicDefinition {
  id: string;
  name: string;
  domain?: string;
  description: string;
  evidence: BusinessLogicEvidence[];
  blocks: BusinessLogicBlock[];
}

export interface BusinessLogicIssue {
  code:
    | 'missing-logic'
    | 'duplicate-logic'
    | 'missing-block'
    | 'duplicate-block'
    | 'unknown-block'
    | 'unknown-attribute'
    | 'invalid-status'
    | 'empty-evidence';
  line: number;
  blockId?: string;
  message: string;
}

export interface ParsedBusinessLogic {
  definition?: BusinessLogicDefinition;
  issues: BusinessLogicIssue[];
}

const BLOCK_TYPES = new Set<BusinessLogicBlockType>([
  'process',
  'rule',
  'calculation',
  'state',
  'entity',
  'scenario',
]);

const STATUSES = new Set<BusinessLogicStatus>([
  'observed',
  'documented',
  'inferred',
  'confirmed',
  'conflict',
  'unknown',
]);

interface MutableSection {
  type: 'logic' | BusinessLogicBlockType;
  id: string;
  line: number;
  attributes: Record<string, string>;
  bodyLines: string[];
  evidence: BusinessLogicEvidence[];
  bodyStarted: boolean;
}

interface ParsedDocument {
  markdown: string;
  firstLine: number;
}

/** 保留原文件行号，兼容 BOM、LF/CRLF 和可选 YAML frontmatter。 */
function removeFrontmatter(markdown: string): ParsedDocument {
  const withoutBom = markdown.startsWith('\uFEFF') ? markdown.slice(1) : markdown;
  const match = withoutBom.match(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!match) return { markdown: withoutBom, firstLine: 1 };

  const removedLines = match[0].match(/\r?\n/g)?.length ?? 0;
  return {
    markdown: withoutBom.slice(match[0].length),
    firstLine: removedLines + 1,
  };
}

function normalizeId(value: string): string {
  return value.trim().toLowerCase();
}

function parseEvidence(
  kind: BusinessLogicEvidenceKind,
  value: string,
  line: number,
): BusinessLogicEvidence | undefined {
  const reference = value.trim();
  if (!reference) return undefined;

  // evidence 属性允许显式写成 source: path，便于单行表达多种来源。
  if (kind === 'other') {
    const match = /^(source|document|data|other)\s*:\s*(.+)$/i.exec(reference);
    if (match) {
      return {
        kind: match[1]!.toLowerCase() as BusinessLogicEvidenceKind,
        reference: match[2]!.trim(),
        line,
      };
    }
  }

  return { kind, reference, line };
}

function isFenceStart(line: string): { marker: string; length: number } | undefined {
  const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
  return match ? { marker: match[1]![0]!, length: match[1]!.length } : undefined;
}

function isFenceEnd(line: string, fence: { marker: string; length: number }): boolean {
  const marker = fence.marker === '`' ? '`' : '~';
  const pattern = new RegExp('^ {0,3}' + marker + '{' + fence.length + ',}[ \\t]*$');
  return pattern.test(line);
}

/**
 * 解析业务逻辑 Markdown。
 *
 * 支持的 block：@logic、@process、@rule、@calculation、@state、@entity、@scenario。
 * 所有 block 正文均作为 Markdown 原样保留；代码围栏中的内容不会被当成 DSL。
 */
export function parseBusinessLogicMarkdown(markdown: string): ParsedBusinessLogic {
  const document = removeFrontmatter(markdown);
  const lines = document.markdown.split(/\r?\n/);
  const issues: BusinessLogicIssue[] = [];
  const blocks: BusinessLogicBlock[] = [];
  let logicSection: MutableSection | undefined;
  let current: MutableSection | undefined;
  let fence: { marker: string; length: number } | undefined;

  const addEvidence = (
    section: MutableSection,
    kind: BusinessLogicEvidenceKind,
    value: string,
    line: number,
  ) => {
    const evidence = parseEvidence(kind, value, line);
    if (!evidence) {
      issues.push({
        code: 'empty-evidence',
        line,
        blockId: section.type === 'logic' ? undefined : section.id,
        message: 'Evidence 引用不能为空。',
      });
      return;
    }
    section.evidence.push(evidence);
  };

  const finishSection = () => {
    if (!current) return;

    if (current.type === 'logic') {
      if (!logicSection) {
        logicSection = current;
      } else {
        issues.push({
          code: 'duplicate-logic',
          line: current.line,
          message: '一个 Markdown 文件只能定义一个 @logic 根节点。',
        });
      }
    } else {
      const statusText = current.attributes.status ?? 'unknown';
      const status = STATUSES.has(statusText as BusinessLogicStatus)
        ? statusText as BusinessLogicStatus
        : 'unknown';

      blocks.push({
        id: current.id,
        type: current.type,
        title: current.attributes.title || current.id,
        ...(current.attributes.objective ? { objective: current.attributes.objective } : {}),
        ...(current.attributes.domain ? { domain: current.attributes.domain } : {}),
        status,
        body: current.bodyLines.join('\n').trim(),
        evidence: current.evidence,
        line: current.line,
      });
    }
    current = undefined;
  };

  const headingPattern = /^##\s+@(logic|process|rule|calculation|state|entity|scenario)\s+(\S+)\s*$/i;
  const attributePattern = /^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*?)\s*$/;

  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = document.firstLine + index;
    const raw = lines[index] ?? '';
    const trimmed = raw.trim();

    if (fence) {
      if (current) {
        current.bodyLines.push(raw);
        current.bodyStarted = true;
      }
      if (isFenceEnd(raw, fence)) fence = undefined;
      continue;
    }

    const fenceStart = isFenceStart(raw);
    if (fenceStart) {
      if (current) {
        current.bodyLines.push(raw);
        current.bodyStarted = true;
      }
      fence = fenceStart;
      continue;
    }

    const heading = headingPattern.exec(trimmed);
    if (heading) {
      finishSection();
      const kind = heading[1]!.toLowerCase();
      const id = normalizeId(heading[2]!);

      if (kind !== 'logic' && !BLOCK_TYPES.has(kind as BusinessLogicBlockType)) {
        issues.push({
          code: 'unknown-block',
          line: lineNumber,
          message: '不支持的业务逻辑 block：' + kind,
        });
        continue;
      }

      current = {
        type: kind as MutableSection['type'],
        id,
        line: lineNumber,
        attributes: {},
        bodyLines: [],
        evidence: [],
        bodyStarted: false,
      };
      continue;
    }

    if (trimmed.startsWith('## @')) {
      finishSection();
      issues.push({
        code: 'unknown-block',
        line: lineNumber,
        message: '不支持的业务逻辑 block：' + trimmed,
      });
      continue;
    }

    if (!current) continue;

    if (!trimmed) {
      if (current.bodyStarted) current.bodyLines.push(raw);
      continue;
    }

    const attribute = !current.bodyStarted ? attributePattern.exec(trimmed) : null;
    if (attribute) {
      const key = attribute[1]!.toLowerCase();
      const value = attribute[2] ?? '';
      const allowed = current.type === 'logic'
        ? new Set(['name', 'title', 'domain', 'source', 'document', 'data', 'evidence'])
        : new Set(['title', 'objective', 'domain', 'status', 'source', 'document', 'data', 'evidence']);

      if (!allowed.has(key)) {
        issues.push({
          code: 'unknown-attribute',
          line: lineNumber,
          blockId: current.type === 'logic' ? undefined : current.id,
          message: '不支持的业务逻辑属性：' + key,
        });
      } else if (key === 'source' || key === 'document' || key === 'data' || key === 'evidence') {
        addEvidence(
          current,
          key === 'evidence' ? 'other' : key,
          value,
          lineNumber,
        );
      } else {
        current.attributes[key] = value;
        if (key === 'status' && !STATUSES.has(value as BusinessLogicStatus)) {
          issues.push({
            code: 'invalid-status',
            line: lineNumber,
            blockId: current.id,
            message: 'status 必须是 observed、documented、inferred、confirmed、conflict 或 unknown。',
          });
        }
      }
      continue;
    }

    current.bodyStarted = true;
    current.bodyLines.push(raw);
  }

  finishSection();

  if (!logicSection) {
    issues.push({
      code: 'missing-logic',
      line: document.firstLine,
      message: '没有找到 ## @logic <id> 根定义。',
    });
    return { issues };
  }

  const definition: BusinessLogicDefinition = {
    id: logicSection.id,
    name: logicSection.attributes.name || logicSection.attributes.title || logicSection.id,
    ...(logicSection.attributes.domain ? { domain: logicSection.attributes.domain } : {}),
    description: logicSection.bodyLines.join('\n').trim(),
    evidence: logicSection.evidence,
    blocks,
  };

  return { definition, issues };
}

/** 校验结构化定义中的重复 ID 和空引用，不判断业务结论是否正确。 */
export function validateBusinessLogic(definition: BusinessLogicDefinition): BusinessLogicIssue[] {
  const issues: BusinessLogicIssue[] = [];
  const seen = new Set<string>();

  if (!definition.id.trim()) {
    issues.push({
      code: 'missing-logic',
      line: 1,
      message: '业务逻辑定义必须有 id。',
    });
  }

  for (const block of definition.blocks) {
    const id = normalizeId(block.id);
    if (!id) {
      issues.push({
        code: 'missing-block',
        line: block.line ?? 1,
        message: '业务逻辑 block 必须有 id。',
      });
      continue;
    }
    if (seen.has(id)) {
      issues.push({
        code: 'duplicate-block',
        line: block.line ?? 1,
        blockId: id,
        message: '重复的业务逻辑 block：' + id,
      });
    }
    seen.add(id);

    for (const evidence of block.evidence) {
      if (!evidence.reference.trim()) {
        issues.push({
          code: 'empty-evidence',
          line: evidence.line ?? block.line ?? 1,
          blockId: id,
          message: 'Evidence 引用不能为空。',
        });
      }
    }
  }

  return issues;
}

/** 解析并完成结构校验；不做业务推理或来源真实性判断。 */
export function parseAndValidateBusinessLogic(markdown: string): ParsedBusinessLogic {
  const parsed = parseBusinessLogicMarkdown(markdown);
  if (!parsed.definition) return parsed;

  return {
    definition: parsed.definition,
    issues: [...parsed.issues, ...validateBusinessLogic(parsed.definition)],
  };
}
