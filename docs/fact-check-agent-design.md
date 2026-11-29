# Fact-checking Agent：需求分析与架构设计

## 1. 目标与范围

建设面向金融服务研究报告、科技行业报告和学术论文的证据核查能力。输入可以是 PDF、DOCX、HTML、Markdown 或 URL；文档可能有参考文献，也可能没有。

系统回答的不是“整篇文章可信不可信”，而是：文档有哪些可核查的陈述；出处是否真实、准确且支持陈述；无引用时能否找到一手证据；是否存在反面证据、数据冲突、计算错误或过时信息；结论是否超出研究设计所能支持的范围；哪些重要陈述仍无法验证。

第一阶段聚焦 Document Fact Checker：核查用户提供的文档。领域模型允许未来扩展 Research Agent，但第一版不建设自主选题、长期研究项目或报告写作平台。

## 2. 设计原则

1. Claim 是最小核查单元。复合陈述拆分为原子 Claim，不用摘要代替原文。
2. Evidence first。先取得可定位的证据，再作判断。
3. 支持与反驳分别检索，避免单向检索造成确认偏差。
4. 未找到证据是 unverifiable，不等于 contradicted。
5. 区分陈述时间、来源发布时间、证据覆盖时间和核查时间。
6. CAGR、增长率、单位换算等确定性计算交给代码；LLM 负责识别口径，不充当计算器。
7. 每个判断可追溯到原始 Claim、来源和证据摘录。
8. 多篇报告复制同一来源，不算多份独立证据。
9. 文档覆盖率不是文档正确率，不生成缺乏统计意义的“整篇准确率”。
10. 证据不足、来源冲突或研究设计不支持结论时，允许明确拒绝判断。

## 3. Claim 分类和核查结论

Claim 类型：historical_fact、statistical、financial、scientific、technical、regulatory、causal、comparative、forecast、opinion。

结论类型：

- supported：现有证据充分支持原始表述。
- partially_supported：部分成立，或缺少重要限定条件。
- contradicted：可靠且相关的证据与原始表述冲突。
- unverifiable：当前证据不足，既不能支持也不能反驳。
- outdated：历史时点可能成立，但在指定当前时点已不成立。
- misleading：字面上可能成立，但上下文、口径或遗漏导致实质误导。
- not_a_factual_claim：观点、预测或非事实陈述，不适用真假判断。

预测和观点仍可检查其假设、证据基础、适用范围和不确定性，不强行做真假二分。Assessment confidence 是对核查判断把握程度的描述，不代表 Claim 为真的概率。

## 4. 端到端流程

~~~mermaid
flowchart TD
  A["输入文档 / Claim / 比较问题"] --> B["1. 固定输入并提取原子 Claim"]
  B --> C["2. 规划检索并获取引用、原始及反面证据"]
  C --> D["3. 阅读来源、定位摘录、建立 Claim-Evidence 关系"]
  D --> E["4. 综合核查与推理审查"]
  E --> F["5. Verdict、Ledger 校验与报告"]
  E -. "涉及数值" .-> G["确定性计算"]
  E -. "科学 / 因果方法复杂" .-> H["方法审查"]
  E -. "结论依赖复杂推理" .-> I["Toulmin / ReasoningIssue"]
  B -. "关系影响 Claim" .-> J["可选 Entity Graph"]
  C -. "人工审核资料" .-> K["可选 Trust Sources"]
  E -. "重大未解风险 / 用户要求" .-> L["可选 Challenger"]
  F -. "多文档比较" .-> M["可选 Cross-document Review"]
~~~

### 4.1 文档解析

由宿主应用提供。保留标题、版本、发布时间、内容 Hash、章节、段落、页码、表格单元格、表题、表注、脚注、图表标题和图例、引用标记、参考文献，以及原文与解析文本之间的定位映射。

扫描件/OCR 和图表数值识别可以后续增加。无法可靠提取的图表不能被默认为已核查。

### 4.2 Claim 抽取与原子化

抽取器保留精确原文、位置、实体、数值、单位、时间范围、分母、适用范围、限定词和引用标记。

例如“云业务收入增长 30%，占集团收入 40%，并推动集团增长”至少拆为增长率、收入占比和增长归因三个 Claim；它们需要不同证据。低可核查性 Claim 也要保留并说明原因，不能静默丢弃。

### 4.3 按领域规划核查方法

| Claim | 优先证据与检查 |
|---|---|
| 企业财务数据 | 审计财报、年报、监管披露；期间、币种、合并范围和会计口径 |
| 市场/宏观统计 | 官方统计、央行、交易所；样本、定义、基期和覆盖范围 |
| 市场规模预测 | 原始统计和计算方法；TAM/SAM/SOM、汇率、通胀、复合增长区间 |
| 学术结论 | 原始论文、补充材料、数据集、系统综述；研究设计和复现情况 |
| 技术能力 | 官方文档、标准、源代码、可复现实验 |
| 技术性能比较 | 相同硬件、版本、数据集、配置和测量方法下的原始 Benchmark |
| 监管政策 | 法律和监管机构原文；司法辖区、发布/生效日期和版本 |
| 因果结论 | 实验或适当的因果识别设计；混杂变量和反向因果 |
| 预测 | 假设、模型、历史误差和情景边界；不把预测写成已发生事实 |

### 4.4 引用核查

分别检查文献是否存在、作者标题年份 DOI 是否匹配、版本是否正确、是否更正或撤稿、原文是否包含被引用结论、页码表格是否正确、来源是否支持 Claim 的全部限定条件，以及是否把二手资料误写成直接引用。引用存在、链接有效、Claim 得到支持是三个不同状态。

### 4.5 没有引用时的检索

从 Claim 生成检索式时保留实体、指标定义、期间、范围和限定词。分别寻找原始数据/研究、官方发布者、独立复核、反面证据、勘误和后续研究，以及定义、样本和统计口径不同的资料。搜索结果只是候选来源，获取原文并定位具体段落、表格或数据字段后才能成为 Evidence。

### 4.6 来源质量与独立性

来源等级只能作为筛选线索，不能作为固定真值权重。监管原文适合确认政策内容，不一定证明政策效果；审计财报适合核对披露数据，不证明管理层预测；同行评审不保证研究设计正确；企业文档适合确认产品功能，性能比较仍需可复现测试。

记录发布者、来源类型、一手/二手、发布时间、证据覆盖时间、获取时间、版本/内容 Hash、修订/撤稿状态和已知上游来源。多个报告复制同一统计不算多份独立证据。

### 4.7 证据匹配与数字核查

每个 Claim 与 Evidence Passage 建立 supports、contradicts、qualifies 或 irrelevant 关系，并记录 direct/indirect、匹配摘录和理由。不能用文本相似度或模型置信度代替证据关系。

数字检查包括同比、环比、CAGR、百分比与百分点、分项加总、占比、加权平均、汇率、币种、单位、通胀调整、样本量、分母、时间窗口和表格/正文一致性。计算前必须明确单位、区间、分母和定义；口径不明时不猜测。

### 4.8 综合核查与推理审查

数字计算、研究方法和论证审查属于 Claim Verification 的组成部分，不是每条 Claim 都要单独启动的 Agent 阶段。

- 有明确数值计算时，使用白名单操作和代码重算；不能信任模型自己提交的 calculatedValue。
- 科学研究、统计、因果和 Benchmark Claim，检查样本、测量、混杂变量、对照组、置信区间、可复现性和外推范围。
- 只有结论依赖复杂推理时，才使用 Toulmin 记录 Grounds、Warrant、Backing、Qualifier、Rebuttal 和替代解释。简单直接事实不需要人为补齐论证模板。
- 发现具体推理问题时才创建 ReasoningIssue，区分疑似、确认、排除和已修正。谬误名称用于指导检查，不作为自动判错标签。
- 推理缺陷不自动意味着事实为假；它说明现有论据可能不足以支持当前结论。

最终论证分析在证据收集后完成一次。研究计划可以先记录需要确认的前提，但不另跑一次完整 Argument Analysis。方法审查与论证审查合并在同一次 Claim Verification 中；只有专业问题确实复杂或存在重大缺口时才独立复核。

## 5. Package 与系统边界

新增 packages/agent-fact-check，发布为 @saga/agent-fact-check。

公共 Package 只包含：

- Document、Claim、EvidenceSource、EvidencePassage、Citation、Verification 领域契约。
- Claim-Evidence 关系、核查状态、核查模式和来源类型。
- Evidence coverage 汇总。
- 按需执行的 Toulmin Claim Argument Analysis、ReasoningIssue 和确定性 Ledger validation。
- 确定性数值计算、显式容差比较和来源依赖分析。
- 无外部服务依赖的纯函数与测试。

宿主应用负责：

- PDF、DOCX、HTML、网页解析、OCR 和页码映射。
- LLM Claim extraction、拆分、分类和计划。
- 搜索、抓取、论文与金融数据 API。
- DOI/引用解析与原文获取。
- BM25、Embedding、向量索引和检索。
- Agent Runtime、调度、重试、并发和预算。
- 数据库、对象存储、审计保留、UI、权限和人工复核。

不依赖 Copilot SDK、CodeBuddy SDK、LangChain、数据库、搜索服务或模型。宿主可以复用现有 Runtime，也可以用普通 TypeScript 服务调用。

## 6. 数据关系

~~~mermaid
erDiagram
  DOCUMENT ||--o{ CLAIM : contains
  CLAIM ||--o{ CLAIM_EVIDENCE : evaluated_against
  CLAIM ||--o{ ARGUMENT_ANALYSIS : reconstructs
  ARGUMENT_ANALYSIS ||--o{ REASONING_ISSUE : audits
  EVIDENCE_SOURCE ||--o{ EVIDENCE_PASSAGE : contains
  EVIDENCE_PASSAGE ||--o{ CLAIM_EVIDENCE : relates
  CLAIM ||--o{ VERIFICATION : assessed_as
  VERIFICATION ||--o{ REVIEW : reviewed_by
  EVIDENCE_SOURCE ||--o{ SOURCE_DEPENDENCY : derives
~~~

Document 是载体；Claim 是核查单元；ArgumentAnalysis 重建证据到结论的推理过程；ReasoningIssue 记录潜在或已确认的推理缺陷；EvidenceSource 是来源实体；EvidencePassage 是来源中的具体证据；ClaimEvidence 表示证据关系；Verification 是不可覆盖的核查历史结果。同一来源可以支持多个 Claim。来源版本变化时应保存新版本或快照，不能静默覆盖历史依据。

## 7. 报告与交互

报告提供文档摘要、Claim 清单、Claim 详情、论证结构、思维谬误/证据选择问题、引用问题、数字问题、研究方法问题、证据缺口和修改建议。每个 Claim 应能定位原文页码/段落，查看支持和反驳摘录、来源元数据、时间和限制。修改建议必须链接到支持该修改的证据。

不要用单一百分数表示整篇文档的真实性。覆盖率是流程指标，不是正确率。

## 8. 质量评估

建立带人工标注的金融服务报告、科技报告和学术论文样本，测量 Claim extraction precision/recall、原文忠实度和原子化、引用解析准确率、Evidence recall@K、证据相关性、支持/反驳/限定关系准确率、Verdict accuracy、calibration、数字计算准确率、高优先级 Claim 漏检率和证据可复现率。

测试集应包含无引用文档、失效链接、二手引用、过时数据、冲突来源、错误单位、错误 CAGR、相关性误写成因果、预测和观点。必须单独评估证据是否真的支持判断，不能只看最终标签。

## 9. 分阶段实施

### P1：文档核查核心
领域模型、Claim/Evidence 关系、引用状态、核查结论、确定性数字计算、Evidence coverage、关键语义测试和一个不绑定 SDK 的宿主集成示例。

### P2：专业核查
来源依赖和引用链、反面证据检索协议、来源修订/撤稿和时间有效性、财务统计口径、研究方法审查、独立复核和人工标注评估集。

### P3：跨文档研究
多文档 Claim 去重与冲突、跨来源证据图、持续更新和过期重核查、主题研究任务与证据库、研究报告生成和 Claim/Evidence 双向链接。

## 10. 关键取舍

- 不建设新的 Agent Framework，复用宿主 Runtime。
- 不集成单一搜索供应商；不同领域的数据源差异大且供应商变化快。
- Evidence 不等于 Knowledge：Evidence 是当前 Claim 的任务证据，Knowledge 是可复用知识。
- 普通核查不启动 Graph、Credibility Rating 或 Challenger；专业能力按 Claim 风险和证据缺口启用。
- 不在公共 Package 保存原始文档或决定数据保留期限。
- 不强制所有 Claim 人工审批；对高影响、证据冲突或低把握判断提供复核入口。
- 不用多个二手来源重复转载代替独立性检查。

## 11. 参考资料

- SciFact：科学 Claim 与证据片段的支持/反驳标注：https://aclanthology.org/2020.emnlp-main.609/
- Crossref REST API：DOI 和出版元数据：https://www.crossref.org/documentation/retrieve-metadata/rest-api/
- OpenAlex API：学术作品、作者、机构和引用元数据：https://docs.openalex.org/
- SEC EDGAR APIs：美国上市公司监管披露：https://www.sec.gov/edgar/sec-api-documentation
- FRED API：宏观经济与金融时间序列：https://fred.stlouisfed.org/docs/api/fred/

这些只是可接入的数据入口，不代表覆盖所有国家、行业或研究领域。每个适配器还需记录覆盖范围、更新时间、许可和使用限制。
