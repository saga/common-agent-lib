# Fact Check：评估集与账本验证实施计划

**状态：P0 已实现，等待本地验证；P1 已启动**  
**范围：** @saga/agent-fact-check、Fact Check Skill、测试数据与验证脚本。  
**目标：** 将 Stipple 的确定性检查、Loki 的阶段化核查、article-fact-check 的可审计账本转化为可测试、可复用的实现；不复制其产品 UI、搜索供应商、Agent 编排或技术栈。

## 设计决定

1. 先建立可验证的数据契约，再接模型和检索器。评估集必须能在没有 LLM、搜索 API、数据库的情况下运行。
2. 账本验证是确定性代码。Validator 检查引用关系、证据定位、核查状态、文档覆盖和数值记录。
3. 领域 package 保持 provider-neutral。使用 TypeScript 和 Node 内置 API；第一阶段不引入 Zod、数据库、向量库或模型 SDK。宿主可用 Python 做 PDF/表格解析、统计检查和数据集预处理，通过 JSON 与 TS 契约交互。
4. 状态与事实结论分离。research status（执行是否完成）不能代替 verdict（证据说明什么）。
5. 不生成文档真实性分数。报告实际覆盖数、缺口和错误类型；评估使用 precision/recall、准确率和漏检率等有明确分母的指标。
6. 不强制多 Agent。同一接口允许单 Agent、多个并行研究任务或人工研究；合并结果必须经过同一个 Validator。

## 计划

### P0 — 领域契约与 Ledger Validator（当前阶段）

- [x] 增加文档快照、内容块、Claim Inventory、研究状态、Search Log、Citation Audit、Evidence Ledger 和 Audit Run 契约。
- [x] 明确 Citation 的 Resolution、Identity、Access、Integrity、Locator、Support 六个独立维度。
- [x] 实现纯函数 Validator：唯一 ID、关系完整性、文档块覆盖、Claim 完成条件、Evidence passage 定位、引用状态一致性、反面检索记录、数字输入和公式记录。
- [x] Validator 返回结构化 issues，不自动修正 Agent 输出，不把 blocked/no evidence 判成 false。
- [x] 为旧的 Claim / Evidence / Assessment 契约保持兼容；新审计对象作为可选的增量能力。
- [x] 增加单元测试，覆盖合法账本、漏 Claim、悬空引用、虚构定位、访问受阻误判、无反面检索、未完成却标 completed、重复 ID 和数值检查缺少输入。
- [x] 更新 README 与 Skill，说明运行时如何调用 Validator。

**验收：** 不访问网络、不调用模型，npm test --workspace=@saga/agent-fact-check 可验证全部 P0 规则；非法账本能返回稳定、可定位的 issue code。

### P1 — Evaluation Dataset 与评估 Runner

- [x] 建立初始版本化 JSON 测试集，覆盖 citation、claim-support、extraction、numeric、counter-evidence、lineage、temporal、scientific-method、audit-completeness；仍需扩充人工复核的真实来源快照。
- [ ] 每个 Case 保存输入片段、gold Claims、gold Evidence/locators、预期机械检查和人工标注说明；不把搜索快照或模型输出当作唯一真值。
- [x] 提供 Evaluation Case/Observation 契约、TS 离线指标函数和 CLI Runner。
- [x] 计算 Claim extraction precision/recall、citation state accuracy、evidence relation accuracy、verdict accuracy、high-priority omission rate 和 audit-validation accuracy。
- [x] 初始回归用例覆盖“来源真实但不支持 Claim”“Bot Wall”“反面证据缺失”“二手来源重复转载”“过期产品状态”“百分比/百分点混淆”等高价值反例；仍需加入可复核的真实文档与证据快照。
- [ ] Python 可用于构造/清洗数据集和科学统计；最终测试入口保持 npm/Node 可执行。

**验收：** 一条命令运行离线评估；输出各类别分项指标和失败 Case ID；没有无定义分母的综合 Truth Score。

### P2 — Deterministic Document Checks

- [ ] 引用元数据校验适配接口（DOI/URL 解析由宿主执行，结果进入统一契约）。
- [ ] 表格/正文重复数字、合计、占比、同比/CAGR 的确定性检查。
- [ ] 公式、输入、单位、期间、精度和容差可复算。
- [ ] 解析质量和 OCR/表格抽取不确定性进入 coverage，不把解析失败当成没有内容。
- [ ] 为 Python 统计检查定义 JSON 输入输出约定；核心 package 不运行不可信模型代码。

**验收：** 同一输入始终得到相同检查结果；所有数值差异都能追溯到输入、单位和公式。

### P3 — Agent Pipeline 与宿主接入

- [ ] 定义可替换阶段契约：Claim extraction、check-worthiness/priority、query planning、retrieval、passage extraction、evidence relation、assessment、omission review。
- [ ] 阶段输入输出绑定稳定 ID，支持重试和并行，但合并后必须验证引用关系与覆盖。
- [ ] 提供无特定 SDK 的 TypeScript 示例；Python parser/research tools 通过宿主 adapter 接入。
- [ ] 加入成本/预算/停止原因记录；未完成任务保持 partial。
- [ ] 后续再考虑跨文档 Claim 去重、持续更新和证据历史版本。

**验收：** 可在 Copilot、CodeBuddy 或普通 Node/Python 服务中接入，不要求公共 package 依赖任何 Agent SDK。

## 目录建议

    packages/agent-fact-check/
      src/
        index.ts
        audit.ts
        evaluation.ts
      test/
        fact-check.test.ts
        audit.test.ts
        evaluation.test.ts
      fixtures/
        evaluation/
          manifest.json
          cases/*.json
    skills/fact-check/
      SKILL.md
      references/
        audit-ledger-and-completeness.md
    docs/
      fact-check-implementation-plan.md

## 非目标

- 不把 Stipple/Loki/article-fact-check 的代码或 Prompt 直接移植进来。
- 不在公共 package 内实现 PDF/DOCX 解析、OCR、网页搜索、爬虫、数据库或 Agent Runtime。
- 不引入必须使用的模型、搜索 API、MCP 服务或人工审批流程。
- 不生成“整篇报告正确率”或加权 Truth Score。
