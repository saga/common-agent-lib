# Fact Check：评估、实体关系抽取与验证实施计划

**状态：** 单一 `@saga/agent-fact-check` package 已整合领域模型、SQLite Artifact/Ledger Repository、Copilot fresh-session Worker、Relation Verification 与 Cross-document Consistency；待 CI 验证及宿主编排集成。  
**范围：** `@saga/agent-fact-check`、Fact Check Skill、Python 抽取工具、测试数据与验证脚本。

## 重要架构决策

- [ADR 0017：采用 Anthropic Cookbook 的实体关系抽取流程](adr/0017-fact-check-entity-relation-extraction.md)。
- [ADR 0018：来源溯源、可信度评级与隔离 Sub-agent](adr/0018-fact-check-provenance-credibility-and-workers.md)。
- [ADR 0019：单一 Fact Check package、持久化、关系级核查与跨文档一致性](adr/0019-fact-check-persistence-relations-and-consistency.md)。
- [ADR 0020：Human-reviewed Trust Sources 与条件式 Challenger](adr/0020-fact-check-trust-sources-and-challenger.md)。
- [ADR 0021：Toulmin 论证分析与思维谬误审计](adr/0021-fact-check-argument-analysis-and-reasoning-audit.md)。
- [ADR 0022：风险驱动的 Fact Check 流程与确定性校验](adr/0022-fact-check-risk-based-workflow-and-validation.md)。
- [可信度评级规则 v1.0](fact-check-credibility-rubric.md)。
- 图抽取采用 Python + Pydantic + NetworkX + JSON；审计账本由同一 npm package 内的 SQLite adapter 持久化，不引入 Neo4j。
- Claude adapter 使用 `messages.parse()`；其余 Provider 实现同一 Pydantic 契约。

## 核心实现原则

以 Anthropic Claude Cookbook 的 [Knowledge Graph Construction with Claude](https://github.com/anthropics/claude-cookbooks/tree/main/capabilities/knowledge_graph) 作为实体关系抽取的默认实现蓝本。优先直接采用其已验证的技术和流程，不另造平行架构。

直接采用的部分：

1. **Pydantic structured output**：用 Pydantic 定义 Entity、Relation、ExtractedGraph 等 Schema；通过 Claude structured outputs 解析为类型化对象，不用自由文本加正则解析。
2. **单文档/单 chunk 联合抽取**：一次模型调用同时抽取实体和 subject-predicate-object 关系；实体包含 type、name、description，关系包含 source、predicate、target。
3. **先抽取、后消歧**：保留各文档的原始实体与关系结果，不在抽取阶段强行合并全局实体。
4. **按 Entity Type 分组消歧**：使用模型根据名称和 description 对 surface forms 聚类；每个输入名称必须且只能出现在一个 cluster 中；canonical name 采用完整、无歧义的名称。
5. **消歧失败安全回退**：未被模型分配的名称保留为单实体 cluster；API 失败时保留原名称，不丢节点。对可能的 over-merge 做检查。
6. **有向多重图**：采用 NetworkX MultiDiGraph；保留方向、不同 predicate 和来源文档，不把多条不同关系压成一条边。
7. **图查询**：将与问题相关的子图序列化后交给模型进行 multi-hop reasoning，不把整个图无差别塞进上下文。
8. **Gold Set 评估**：按文档计算 Entity / Relation Precision、Recall、F1，并报告漏抽实体和关系。
9. **先内存、后持久化**：Cookbook 示例默认在内存中构图，不引入数据库。先用 JSON 保存抽取快照、gold set 和导入导出数据；只有出现跨运行增量更新、共享查询或持久化图服务需求时，再增加 SQLite/Postgres Repository。

允许针对非 Claude Provider 做薄适配：保留同一 Pydantic/JSON Schema 契约，通过 provider 的 JSON Schema structured output 或 tool/function calling 实现；不复制 Claude SDK 的专有 API。Claude 专有的 `messages.parse()`、模型名和参数封装放在 adapter 中，不进入领域模型。

## Fact Check 必须补充的最小扩展

Anthropic Cookbook 是知识图谱构建示例，不是审计级 Fact Check。只增加核查所必需的字段，不重造图模型：

- 每条 Entity Mention / Relation Assertion 保存 document ID、chunk ID 和原文 quote/span。
- 抽取结果保留 extraction run、model、prompt/schema version 和原始 JSON snapshot。
- 关系端点必须能映射到本次抽取的实体；无效端点由代码拒绝或列为 validation issue。
- 保留关系的原始 predicate，不在抽取阶段强制映射到大型固定本体。
- Fact/Claim 与关系断言分开：原文断言是可追溯记录，canonical graph edge 是消歧后的图视图，不能将抽取结果直接当成已验证事实。
- Fact Check 的 Evidence 关系继续使用现有 Evidence Ledger；关系抽取必须能追溯到具体原文，不把来源文档名称当作充分证据。
- 对高风险或冲突关系，增加支持/反驳证据检查；没有证据不能自动推断关系为 false。

这些字段是 Fact Check 审计边界，不应反向改变 Anthropic 的基础抽取模式。

## 当前已有实现

### P0 — Audit Ledger Validator

- [x] 文档快照、内容块、Claim Inventory、研究状态、Search Log、Citation Audit、Evidence Ledger 和 Audit Run 契约。
- [x] Citation 的 Resolution、Identity、Access、Integrity、Locator、Support 六个独立维度。
- [x] 纯函数 Validator：唯一 ID、关系完整性、文档块覆盖、Claim 完成条件、Evidence passage 定位、引用状态一致性、反面检索记录、数字输入和公式记录。
- [x] 非法账本返回结构化 issues，不自动修正 Agent 输出，不把 blocked/no evidence 判成 false。
- [x] 单元测试已添加；**尚需在实际 checkout 中运行 build、typecheck、test 验证**。

### P1 — Evaluation Dataset 与 Runner

- [x] 初始版本化 JSON 测试集。
- [x] Evaluation Case/Observation 契约、TS 离线指标函数和 CLI Runner。
- [x] Claim extraction precision/recall、citation state accuracy、evidence relation accuracy、verdict accuracy、high-priority omission rate 和 audit-validation accuracy。
- [ ] 扩充人工标注的真实文档、来源快照、页码和 evidence locator。
- [ ] 为 Entity / Relation Extraction 增加独立 Gold Set，采用 Anthropic Cookbook 的 P/R/F1 基线，同时补充 predicate、direction 和 evidence-span 准确率。Anthropic 示例的 Relation 指标只比较 canonicalized source/target，忽略 predicate，因此只能作为连接发现能力的宽松指标，不能单独代表关系语义准确率。

### P2 — Anthropic 风格 Entity / Relation Extraction

- [x] Python 子包及 Pydantic `Entity`、`Relation`、`ExtractedGraph`、`Cluster`、`ResolvedClusters`，核心 Schema 对齐 Cookbook。
- [x] Claude adapter：使用 `messages.parse()` 和 Cookbook 风格 structured output prompts。
- [x] 非 Claude `CallableGraphAdapter`：复用同一 Pydantic Schema，provider-specific JSON Schema/tool calling 留在适配层。
- [x] 每个调用方提供的 document chunk 独立联合抽取实体和关系，保存 document/chunk/content hash/model 元数据；可选关联 Claim IDs、原文 quote 和 parser source location，并复制到 graph edges。
- [x] 按 Entity Type 执行 LLM cluster resolution；验证 cluster 覆盖，漏项补 singleton，异常回退不丢节点。
- [x] alias-to-canonical 映射和 NetworkX MultiDiGraph，保留方向、predicate、source document 和 chunk。
- [x] Cookbook 风格 hub-node summarization：`EntityProfile`、`TimeRange`，结合来源文档 excerpts 和图邻居关系生成 profile，并记录 profile 来源文档。
- [x] 相关子图序列化；raw extraction snapshot 与 canonical MultiDiGraph 均支持 JSON 保存/加载。
- [x] 初始 gold-set evaluator：Entity、完整 Relation Triple、endpoint/direction 和 predicate 指标。
- [x] 单元测试覆盖基本构图、漏项回退、失败回退、端点校验、方向保留、resolver canonical 名称、Claim/source provenance、raw snapshot 与 graph JSON round-trip、摘要上下文、adapter 契约和方向错误评估。
- [ ] 增加 over-merge/under-merge 的人工 gold cases、真实文档样本和 Evidence Span 测试。
- [ ] 将原始 Relation Assertion 映射到现有 Claim、Evidence Ledger，验证关系原文位置与支持/反驳证据。

**当前实现目录：** `packages/agent-fact-check/python/`。安装与调用方式见其 README。

**验收：** 第一阶段代码已提交；需等待 Python CI 执行并通过。Claude API 的端到端验收需要配置 Anthropic credentials；非 Claude adapter 使用 fake/provider contract 测试。

### P3 — Fact Check 关系核查集成

- [x] TypeScript `RelationAssertion` 契约：关系方向、predicate、source document/chunk、Claim IDs、原文 quote 和 source location。
- [x] Python NetworkX JSON → TypeScript Audit Ledger assertion 转换函数。
- [x] Audit Ledger Validator 检查关系端点、Claim 引用、source document 一致性和 quote 可追溯性。
- [x] Audit Ledger 增加 `RelationEvidenceLink`，将 supports / contradicts / qualifies / irrelevant passage 关联到具体关系断言，并校验 assertion 与 inspected passage 引用。
- [x] RelationAuditRecord / RelationVerificationAssessment：关系独立研究状态、Verdict、Evidence Passage、Assessor 和时间；完成 Audit 不允许遗留未核查关系。
- [x] 对关系 Verdict 校验 Evidence Link：supported 必须有 supports，contradicted 必须有 contradicts；unverifiable 必须有关系级 support/independent search。
- [x] Cross-document consistency：对已 canonicalize 的 Subject + Predicate 候选分组，确定性比较 polarity、数值、单位、时间、period、scope 和 source lineage。
- [x] 将 corroboration、polarity/numeric conflict、temporal/scope difference、shared upstream source 和 incomplete context 区分为不同 finding；finding 只生成待复核项，不自动裁决真伪。
- [x] ConsistencyReviewRun 保存源 Audit revision、Assertion snapshot、finding 和带 assessor 的 resolution；SQLite Repository 校验源 revision Hash 与文档归属。
- [ ] 增加真实跨文档 Gold Set；覆盖语义相似但表述不同、实体消歧错误、单值 Predicate 的类别冲突、时间窗口、分母和币种换算。
- [ ] 宿主负责向比较器提供稳定 canonical entity IDs、规范化 predicate、单位换算规则和来源上游 lineage；当前 comparator 不做语义推断或汇率换算。

### P4 — Provenance、Credibility 与隔离 Sub-agent

- [x] 可信度评级契约：Claim、RelationAssertion、Entity Identity 三种目标分别评级；完成态 Verdict 同样记录 assessor actor。
- [x] Artifact reference：原始文档、规范化文本、parser source map、source capture、graph/extraction snapshots、worker outputs 和报告可保存为带 hash/version 的不可变 artifact；completed audit 必须引用 hash 匹配的原始文档 artifact。
- [x] 六个维度：source quality、evidence directness、independence、consistency、temporal relevance、scope match。
- [x] 定性等级与版本化 Rubric；明确不是事实为真的概率，不做无依据的加权平均。
- [x] 记录 assessor kind/id/name、provider/model/version、prompt/rule version、时间、理由、支持/反驳 passage 和已完成搜索记录。
- [x] Entity identity resolution 单独记录，不把实体消歧成功误当成实体相关 Claim 为真。
- [x] Audit Ledger Validator 校验已提供评级的目标、assessor、rubric、证据 passage 和搜索记录；评级不是每个 Claim 的完成门槛。
- [x] 通用 Sub-agent Work Plan：按 document chunk、Claim、Relation、Entity 分配独立任务；冻结输入及 hash，默认不暴露 sibling outputs，不共享可变 context。宿主可按章节/主题分组普通 Claim，只对风险高或存在争议的工作单独隔离。
- [x] Worker execution provenance：worker、provider/model/prompt/skill/runtime、输入 hash、输出引用、时间和状态。
- [x] Python 图节点 mention 和关系 edge 保存 document/chunk/content hash、Claim、source location/quote、extraction run、task、worker、model 与 prompt lineage；实体 surface form 通过代码匹配原文并保存 chunk-relative exact character spans。
- [x] `@saga/agent-fact-check/src/workers/copilot.ts`：每个 WorkItem 创建全新 Copilot Session，校验输入 Hash，保存模型/Prompt/Runtime 身份和输出 Artifact 引用，完成后关闭 Session。
- [ ] 宿主集成 Worker scheduler、失败重试、输入 Resolver、Prompt Builder、权限策略和 Reducer；将 WorkExecution 写回 Audit Ledger 并调用 SQLite Repository。
- [ ] 增加不同 Agent/模型间的评级一致性、校准数据与人工复核流程。
- [ ] 对关系冲突和 Entity over-merge 建立人工复核队列。

**验收边界：** 领域契约、Rubric、Python lineage 字段和基础测试已提交；GitHub Actions 仍需执行。Sub-agent 的真实上下文隔离必须由宿主 runtime 实现，不能仅靠 prompt 或 TypeScript 类型保证。

### P5 — 持久化扩展

- [x] `@saga/agent-fact-check/src/storage/sqlite.ts`：Node `node:sqlite` 保存 Audit 元数据和 append-only revision；文件系统按 SHA-256 内容寻址保存不可变 Artifact。
- [x] `saveAudit()` 先运行 `validateAuditLedger()`，再验证 Artifact 是否已持久化且 Hash / Role 一致。
- [x] ConsistencyReviewRun 独立版本化保存，并 pin 到具体 Audit revision / Hash；拒绝源 revision 缺失或文档归属不匹配。
- [ ] 增加 Artifact 恢复/备份、保留策略、损坏巡检和并发写入压力测试。
- [ ] 需要多主机并发写入或共享服务时，新增 PostgreSQL Repository adapter；不改变领域契约。
- [x] JSON 继续作为可移植快照、Gold Set 和交换格式。

### P6 — Argument Analysis 与 Reasoning Audit

- [x] 增加 Toulmin-style `ClaimArgumentAnalysis`：grounds、warrant、backing、qualifier、rebuttals、alternative explanations 和 canonical assumption references。
- [x] 增加独立 `ReasoningIssue`：概念、推理、结构、诉诸和证据选择五类；疑似问题必须提供可执行检查项。
- [x] Audit Ledger Validator 检查 Claim、analysis、Evidence Passage、assumption 和 search 的引用关系；关键 Claim 可通过 `reasoningReviewRequired` 要求完成论证审查。
- [x] Challenger 可以直接挑战中高影响、尚未消除的 reasoning issues，counter-search 必须回链到对应 issue 和 Claim。
- [x] Worker contract 增加 `argument_analyze` work kind 及 argument/reasoning 输入引用。
- [x] Fact Check Skill 将最终论证分析放在证据检查之后；只检查承重推论，明确 reasoning issue 不等于事实为假。
- [ ] 宿主在同一次 Claim Verification 中完成按需 Argument Analysis，不再对每个 Claim 执行前后两轮完整分析。
- [ ] 增加带人工标注的推理错误/非错误案例，评估 false-positive rate、issue type accuracy 和 materiality calibration。
- [ ] 将论证分析与 ReasoningIssue 在最终报告 UI 中呈现，并支持原始 Claim、Evidence、搜索和 Challenger 结果之间的跳转。

### P7 — Correctness fixes and workflow reduction

- [x] 修复 Trust Source Ledger 校验中的声明顺序错误，避免实际使用 Trust Source 时访问未初始化变量。
- [x] 普通完成态不再强制每个 High/Critical Claim、Relation 和模糊实体都生成六维 CredibilityRating；评级仍可按需记录并校验。
- [x] NumericCheck 增加白名单 operation；完成态 Validator 从 inputs 确定性重算 calculatedValue，再比较 reportedValue 和 tolerance。
- [x] 完成态 Verdict 所使用的 Evidence Passage 必须有精确摘录和稳定定位；支持页码、章节、表格、图表、URL fragment、API path 等来源定位。
- [x] Cross-document consistency 增加单值 Predicate 的类别冲突；只有双方明确标记 singleValued 才报告不同 object，避免把多值关系误报。
- [x] Graph entity alias 按 Entity Type 命名空间，防止跨类型同名实体覆盖；歧义关系端点必须提供类型。
- [x] Graph Relation 只关联模型明确给出的相关 Claim IDs，并校验来源原文摘录；不再把 Chunk 的所有 Claim IDs 复制到每条关系。
- [x] Graph 只作为按需分支；只有关联 Material Claim 且有精确来源引用的关系才进入 Relation Verification。
- [x] Fact Check Skill 收敛为五个默认阶段；Citation Retrieval 合并为一次检索工作，数字/方法/论证审查在 Claim Verification 内按需执行。
- [x] Challenger 默认随机抽样关闭；显式请求或重大未解风险才启动，优先复用已有反证搜索。
- [x] Worker 规则改为按章节/主题分组普通 Claim，只对高风险、争议和 Challenger 任务使用独立 Session。
- [ ] GitHub Actions 完成 Node.js 24 TypeScript build/typecheck/test 与 Python graph pytest 验证。

**验收原则：** 可选能力不成为普通 Claim 的硬性完成门槛；新增校验只约束真正用于 Verdict 的证据和实际执行的专项检查。数字结果由白名单运算重算，Graph 关系必须回到 Claim 和原文，来源质量评级不能代替证据支持判断。

## 技术边界

- Python：Pydantic、Anthropic SDK adapter、NetworkX、评估脚本和复杂文档解析适配。
- TypeScript：单一 package 内包含 Fact Check 领域契约、Audit Ledger Validator、确定性检查、Evaluation Runner、SQLite 存储模块和 Copilot Worker 模块。
- Provider：Claude 优先实现；其他 provider 适配同一结构化输出契约。
- 存储：NetworkX 图快照使用 JSON；Audit Ledger 使用同一 package 内的 SQLite + 文件系统 Artifact adapter；不引入图数据库。
- 不引入完整本体、固定的庞大 predicate taxonomy、图数据库、独立向量数据库或强制多 Agent 编排。

## 非目标

- 不将 Cookbook 示例误称为生产级 Fact Check 系统。
- 不将模型抽取的 Entity / Relation 直接视为真实事实。
- 不因抽取到同一组实体就判定关系正确。
- 不以 relation endpoint 命中率替代 predicate / direction / evidence 的准确率。
- 不把 fallacy taxonomy 做成独立大型本体；只保留能驱动核查任务的稳定类型。
- 不将推理缺陷直接转换为“事实为假”，也不从文本诊断作者的心理状态。
- 不在缺少实际需求时提前引入数据库或完整知识图谱平台。
