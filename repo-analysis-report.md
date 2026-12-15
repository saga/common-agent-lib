# common-agent-lib 仓库分析报告：`packages/*` 与 `whole/`（排除 Rust 项目）

- 日期：2026-12-15
- 范围：`packages/*` 的 18 个 npm 包 + `whole/agent-dreaming`。不含 `whole/rust-agent`（Rust 项目）、`app/`、`skills/`（仅在与包边界相关时提及）。
- 方法：全量清点文件/行数与 `package.json`/`tsconfig`；逐包运行 `build` / `typecheck` / `test`；根目录 `npm run verify`；对全部 18 个包做 `npm pack --dry-run`；`npm audit`；对构建失败与测试失败做定点复现与源码核对。所有结论均附文件路径与行号，可复现。

## 0. 结论摘要（先看这节）

这个仓库的**架构意图是清醒的**：18 个小包各自边界清楚、README 对“不做什么”的讨论也诚实（根 `README.md`、`PATTERNS.md`）。但**当前 HEAD（`4c93fbe`，提交信息为 `ddddd`）的工程状态不可发布**：

1. **根 `npm run verify` 是红的。** Copilot SDK 从 `@github/copilot-sdk` 改名为 `@microsoft/copilot-sdk` 时只改了 `package.json` 和 lockfile，两个包的源码与测试仍在导入旧包名（`packages/copilot-agent-runtime/src/index.ts:4`、`packages/agent-fact-check/src/workers/copilot.ts:2`）。`copilot-agent-runtime` 运行时直接 `ERR_MODULE_NOT_FOUND`，整包测试 0 通过。
2. **`@saga/agent-fact-check` 的本地可信源库整体不可用。** `src/storage/trust-sources.ts` 引用了从未定义/导入的 `TRUST_LEVELS` 与 `SOURCE_KINDS`（第 31、104、172、188 行），该库的每个写入入口都会抛 `ReferenceError`——即“人工审核的可信来源”这条核心链路实际上是死的。该包 108 项测试 25 项失败。而在该常量问题之外，审计校验器还有四个在类型中声明却从未实现的检查码、一组可被伪造 `status` 绕过的门禁、以及裁决与所引段落脱钩的绑定逻辑（见 §4.2）——“审计账本可信”这一核心承诺目前并不成立。
   附带地，`whole/agent-dreaming` 虽然 95/95 测试通过，其组合层有三项高优先级逻辑问题（见 §4.1）：超大 experience 可永久卡死某个 scope、默认组合入口绕过触发阈值、引擎自动产生的记忆永远停留在不可检索的 `candidate` 态。
3. **多个包打出的 tarball 里没有可用的 JS 入口。** `agent-memory`、`agent-rules`、`agent-state-machine` 的 `rootDir: "."` 让产物落在 `dist/src/index.js`，而 `exports` 指向 `dist/index.js`；另外 5 个没有 `files` 字段的包（`agent-knowledge`、`markdown-workflow` 等）的 tarball 里没有任何 `.js`（却包含 `src/`、`test/`）；`agent-fact-check` 因构建失败打出**空壳包**（只有 README + package.json）。根 CI 从不做 pack 验证（只有 `whole/agent-dreaming` 的 CI 有），所以这些问题长期未被发现。
4. **没有任何包带 LICENSE**（共 19 个含 dreaming），`whole/agent-dreaming` 的 `files` 还声明了一个不存在的 `LICENSE`。
5. **工程化基线缺失**：无 lint/format/coverage，无 `prepack`（仅 `agent-stage-cache` 有 `prepare`），CI 不做 `npm audit`（当前根依赖树有 1 个 critical：`cross-spawn` 传递依赖）、不测 Node 22（尽管多数包声明 `engines >=22.13`）、不做真实 SDK 集成测试（全部 fake）。
6. **“测试通过”的小包里藏着已复现的功能/安全缺陷**：如 `@saga/agent-structured-output` 的围栏 JSON 正则双重转义导致围栏数组解析必然失败；`@saga/agent-tracing` 的脱敏可被驼峰键（`accessToken`、`sessionToken`）绕过且公开 store 可完全绕过脱敏；`@saga/agent-memory` 的 NaN 预算策略等价于无限预算；`@saga/agent-knowledge` 的检索命中会携带受限内容。这些均已在本地以内存复现脚本验证（见 §6），且现有测试未覆盖。

严重度定义：**P0** = 构建/测试失败或发布产物不可用；**P1** = 功能错误、预算/安全边界可绕过、数据可能不一致；**P2** = 明显的设计风险或一致性缺陷；**P3** = 文档/风格债。

## 1. 验证基线（2026-12-15 本地复现，Node v24.14.1 / npm 11.11.0）

命令：根目录 `npm run verify`；逐包 `npm test --workspace=<name>`；`whole/agent-dreaming` 同理；全部包 `npm pack --dry-run`。

| 包 | src LOC（不含 test） | 测试数 | 结果 |
|---|---|---|---|
| `@saga/advisor-service` | 1,688 | 35 | ✅ 通过 |
| `@saga/agent-context` | 378 | 12 | ✅ |
| `@saga/agent-context-explorer` | 870（`src` 含 tsx） | 17 | ✅（但无渲染测试且有已复现崩溃，见 §6.3） |
| `@saga/agent-contracts` | 363 | 手工脚本（`tsx test/contracts.test.ts`） | ✅ |
| `@saga/agent-eval` | 83 | 2 | ✅ |
| `@saga/agent-fact-check` | 3,863（TS）+ Python 子包 ~940 | 108 | ❌ **83 通过 / 25 失败** |
| `@saga/agent-knowledge` | 265 | 9 | ✅ |
| `@saga/agent-memory` | 201 | 9 | ✅（但 tarball 不可用，见 P0-3） |
| `@saga/agent-rules` | ~50 | 2 | ✅（tarball 不可用） |
| `@saga/agent-skill` | ~90 | 4 | ✅ |
| `@saga/agent-stage-cache` | 331 | 5 | ✅ |
| `@saga/agent-state-machine` | ~40 | 2 | ✅（tarball 不可用） |
| `@saga/agent-structured-output` | ~40 | 3 | ✅ |
| `@saga/agent-tracing` | 474 | 6 | ✅ |
| `@saga/codebuddy-agent-runtime` | 597 | 25 | ✅（另有逻辑问题，见 §3.2） |
| `@saga/copilot-agent-runtime` | 669 | 1（文件级） | ❌ **无法运行：模块找不到** |
| `@saga/document-core` | 317 | 10 | ✅ |
| `@saga/markdown-workflow` | 672 | 8 | ✅ |
| `whole/agent-dreaming`（`@saga/agent-dreaming`） | 5,795（`src/`，含 bench 为 5,878） | 95 | ✅ 95/95 通过，typecheck/build 干净 |

体量总计：`packages/*` 源码约 11,037 行 / 测试约 5,946 行（42 个测试文件）；`whole/agent-dreaming` 源码约 5,795 行 / 测试约 3,091 行（17 个测试文件）。

> 重要背景：根 CI（`.github/workflows/ci.yml`）在 Node 24 上跑 `npm ci && npm run verify` + 每周 Node 26 兼容性。HEAD 上 `verify` 的 build 阶段就会失败，因此**当前 main 的 CI 必然是红的**，且最近两个提交（`4c93fbe`、`fd70cd1`）信息均为无意义的 `ddddd`，其中 `4c93fbe` 只改了 5 个 `package.json` 和 lockfile、未同步改导入路径。

## 2. P0：阻断构建与发布的问题

### P0-1. Copilot SDK 改名未完成（`@github/copilot-sdk` → `@microsoft/copilot-sdk`）

- `packages/copilot-agent-runtime/src/index.ts:4` 与 `test/runtime.test.ts:12` 仍导入 `@github/copilot-sdk`；`packages/agent-fact-check/src/workers/copilot.ts:2` 与 `test/copilot-worker.test.ts:6` 同样。两个包的 `package.json` 已声明 `@microsoft/copilot-sdk ^2.0.13`（`copilot-agent-runtime/package.json:20`、`agent-fact-check/package.json:44`），lockfile 中只有 `@microsoft` 版本。
- 后果：`copilot-agent-runtime` 构建报错 `Cannot find module '@github/copilot-sdk'` 且运行时测试直接 `ERR_MODULE_NOT_FOUND`。`agent-fact-check` 那边是 `import type`，被 tsx 擦除后运行时可跑，但 `typecheck/build` 必然失败——这种“测试能跑、类型检查挂”的状态极具迷惑性。
- 附带同源问题：`copilot-agent-runtime/src/index.ts:105` 读取的是旧式 `session.usage.getMetrics`，而已安装的 `@microsoft` SDK 是 `session.rpc.usage.getMetrics`（`advisor-service` 是用后者的，见 `packages/advisor-service/src/advisor-service.ts:137-139`）。即便改完包名，这条 session 用量路径也会**静默返回 `undefined` 永远失效**。
- fake 测试把错误契约固化了：`copilot-agent-runtime/test/runtime.test.ts` 的 fake session 实现的是 `session.usage.getMetrics`，等于为已不存在的 API 背书。
- 文档残留：根 `README.md:9,14` 的依赖列仍写 `@github/copilot-sdk`；`.workbuddy-ai/memory/2026-12-05.md:6` 甚至记录了“`typecheck fails in copilot-agent-runtime`”这一已知未决状态。远端还有一条未合并完成的 `chore/migrate-microsoft-copilot-sdk` 分支——迁移显然做了一半就进了 main。

### P0-2. `agent-fact-check` 的 trust-sources 引用未定义常量

- `packages/agent-fact-check/src/storage/trust-sources.ts:31`（`validateTrustLevel`）、`:104`、`:172`、`:188` 使用 `TRUST_LEVELS`、`SOURCE_KINDS`，但这两个标识符在任何文件中都没有定义或导入（全仓 `grep` 仅此 4 处引用）。`add()` 第一步就调用 `validateTrustLevel`，因此 `LocalTrustSourceLibrary` 的全部写路径抛 `ReferenceError`，`get()` 的校验路径同样。
- 测试现状：`test/trust-sources.test.ts` 4 项相关用例全部以该错误失败（“stores approved source content locally…”、“review changes are append-only…”、“detects modified content…”、“rejects unsafe source IDs…”）。
- 该常量自引入提交 `3b9e534 feat(fact-check): add local trust sources and challenger` 起就不存在，意味着这个功能自落地起从未真正可用、且从未被 CI 成功验证过。

### P0-3. `agent-fact-check` 审计校验器大面积回归（25 项失败中的约 20 项）

- 失败分布：审计账本校验类约 17 项（`keeps partial audits visibly partial`、`rejects a supported verdict when the only linked evidence contradicts…`、`records who rated Claim credibility…`、`accepts a comparative-decision audit input mode` 等）、可选挑战者逻辑 2 项（`explicit opt-out overrides challenge keywords`、`allows the Challenger to target a reasoning issue…`）、真实世界用例 2 项（上海 AI 成因 claim 期望 `unverifiable` 实际 `moderate`；`Audit references an artifact that is not durably stored… capture-source-ccdi`）、SQLite 制品 1 项（内容寻址制品比对失败）、trust-sources 4 项（即 P0-2）、数值比较 1 项（`compares numeric values only within explicit tolerance`）。
- 形态值得注意：多数失败是“期望 `validateAuditLedger(...).valid === true`（或应存在某 issue code），实际相反”。`baseLedger()` 本身仍能通过（`accepts a complete traceable audit ledger` 在通过之列），说明 2026-11-29 前后连续多笔 `fix(fact-check): strengthen verdict…`（该日有 5 个同名提交）和 `9198e0d fix(fact-check): require snapshots for all used evidence`（只改了 `src/audit.ts` 11 行，未更新任何测试）收紧了校验规则、但夹具/预期未同步——**校验器语义与测试语义已经漂移，必须先做语义裁决**：是校验器误杀（例如把 `partial` 审计也纳入“已完成裁决必须有快照”之类的要求），还是夹具过时。逐项裁决前不应通过改测试预期了事。

### P0-4. 发布产物（tarball）不可用——系统性问题

对 18 个包执行 `npm pack --dry-run --json` 的实测结果（在本地已构建前提下；干净 clone 时 `dist/` 根本不存在，见下）：

| 类别 | 包 | tarball 实测 |
|---|---|---|
| 入口存在 | advisor-service、agent-context、agent-context-explorer、agent-contracts、agent-eval、agent-skill、agent-stage-cache、agent-structured-output、agent-tracing、codebuddy-agent-runtime、document-core | ✅ 有 `dist/index.js` |
| **无任何 JS** | agent-knowledge、agent-memory、agent-rules、agent-state-machine、markdown-workflow、copilot-agent-runtime | ❌ tarball 只有 README/package.json/src/test/tsconfig（5 个文件） |
| **空壳** | agent-fact-check | ❌ 只有 README + package.json 两个文件 |
| **exports 指向不存在的文件** | agent-memory、agent-rules、agent-state-machine | ❌ `exports` → `./dist/index.js`，实际产物是 `dist/src/index.js`（其 `tsconfig.json` 的 `rootDir` 是 `"."` 而非 `"src"`） |

根因组合：

- 7 个包（contracts、knowledge、memory、rules、state-machine、copilot-runtime、markdown-workflow）**没有 `files` 字段**，npm 打包依赖 `.gitignore` 兜底，结果是把 `src/`、`test/` 打进包、把 `dist/` 排除在外（实测 6/7 的 tarball 零 JS；contracts 因 `main` 被强制包含而例外）。
- 除 `agent-stage-cache`（有 `prepare`）外，**没有任何包有 `prepack`**；在干净 clone 上直接 `npm publish` 会发出没有 `dist/` 的包。
- 测试全部通过 `tsx` 直接从 `src/` 导入，从不触碰 `dist/`，因此 `rootDir` 写错这种错误绿灯放行。根 `ci.yml` 与 advisor 专属 CI 都没有 pack 冒烟；只有 `whole/agent-dreaming` 的 CI（`.github/workflows/agent-dreaming.yml`）做了“打包后在隔离消费者中真实导入”——这正是该包至今没有 P0 的原因，建议把该模式推广到全部包。

### P0-5. 无 LICENSE、发布元数据缺失

- 仓库根目录及 19 个包（含 dreaming）均无 `LICENSE` 文件，所有 `package.json` 都没有 `license` 字段：按 npm 规则即 “All rights reserved / UNLICENSED”，无法判断可否合法发布与分发。
- `whole/agent-dreaming/package.json` 的 `files` 声明了 `LICENSE`（文件不存在）、`DECISION.md`、`ARCHITECTURE-ANALYSIS.md`、`IMPLEMENTATION-CHECKLIST.md` 一并打进发布包——前三份是内部决策/清单文档，并非面向消费者。
- 全部包都没有 `repository`、`author`、`publishConfig`、关键词；根 `package.json:4` 是 `"private": true`（根包），子包未做相应声明。也没有任何发布/版本管理流程（无 changeset、无发布 workflow、无 tag）。

## 3. P1：功能错误与边界绕过（运行时包）

这一节的证据来自对三个运行时包源码的逐行核对；每一条都是已确认行为（不是风格意见）。

### 3.1 `copilot-agent-runtime`

1. **`timeoutMs` 管不到关键阶段（高）。** watchdog 只在 `sendAndWait` 外围创建（`src/index.ts:517-533`），但排队等锁（`:450,:642-657`）、调用 `getCopilotSessionUsageMetrics`（`:503`，无超时）、`setModel`（`:504`）都在其外。metrics RPC 挂住或锁排队时，`runTurn` 可无限期等待，与“timeout”承诺矛盾。
2. **没有 `AbortSignal`，`cancelTurn` 与 `runTurn` 脱钩（高）。** 入参没有 `signal`（`:286-299`）；`cancelTurn`（`:570-583`）发出 abort 并等 idle，但无法 reject 正在等待的 `runTurn`；若 `sendAndWait` 在 abort 后永不 settle，调用方收到 `idle:false` 而锁仍被占。尚未拿到锁的排队 turn 根本无法取消（`activeTurns` 在拿锁后才登记，`:452`）。
3. **非超时类 `sendAndWait` 错误不 abort session（高）。** catch 里仅当 `isCopilotWaitTimeout(error)` 才 abort（`:552-556`）；其他 SDK 错误直接 rethrow 并释放锁（`:558-566`），底层 session 可能还在运行，下一个 turn 会与活着的 session 竞争。
4. **`timeoutMs`/`abortIdleGraceMs` 未校验（中）。** 构造时不校验（`:334`）：传 `Infinity` 时 `setTimeout` 被钳到约 1ms，且错误文案 `"Timeout after Infinityms…"` 过不了 watchdog 自己的正则 `^\d+`（`:666-669`），abort 分支被跳过。CodeBuddy 包做了校验（`codebuddy-agent-runtime/src/index.ts:311-313`），Copilot 包没有。
5. **`client.start()` 失败泄漏 client（中）。** 在 try 内创建并启动（`:353-354`），catch（`:369-374`）从不调用 `client.stop()`；Advisor 的对应代码会停（`advisor-service.ts:100-102`）——同一套生命周期逻辑复制了两份、修复只落在一边。
6. **重复 `turnId` 破坏 `activeTurns`（中）。** `Map.set` 无条件覆盖（`:452`）、`finally` 无条件删除（`:565`）：不同 `lockKey` 的并发 turn 若共用 `turnId`，先结束者会删掉后者的登记，`cancelTurn`/`activeTurnCount` 随之失效。
7. **provider-event 用量丢弃 Nano-AIU（中）。** `normalizeCopilotModelCallUsage`（`:187-193`）从不读 `copilotUsage.totalNanoAiu`/`aiCreditsStatus`（Advisor 的 `usage.ts:30-33` 读了），叠加 P0-1 的旧路径问题，本包的 `totalNanoAiu` 实际基本恒为空；合并逻辑还把“metrics+event 混合”误标为 `"provider-event"`（`:246-257`）。
8. 低优先：`isCopilotSessionNotFound` 对非 `Error` 的 JSON-RPC 抛出对象返回 `false`（`:82-83`），这类恢复路径走不到；`deleteSession` 会在 runtime 已停止时通过 `await this.start()` 把它复活（`:436-439`）。

### 3.2 `codebuddy-agent-runtime`

1. **声明了 schema 的任务可“无输出成功”（中）。** `resolveCodeBuddyStructuredOutput` 在既无 `structured_output` 又无可解析 JSON 文本时返回 `undefined`（`src/index.ts:252-255`），`run()` 直接成功返回（`:481-492`），即使调用方传了 `input.schema`。宿主必须自己记得判空，没有类型层面的保护。
2. **宿主回调抛错被误报为 SDK 错误并杀掉任务（中）。** 消费循环里 `onEvent/onText/onSessionId` 无保护调用（`:435-446`），其异常被外层 catch 吞入并重包装为 `sdk-error`（`:469-475`）——遥测回调的一个 bug 会让真实任务失败且错误归因错误。
3. **无 `interrupt` 时泄漏后出现的 query 句柄（中）。** `interrupt` 可选（`:82-84`），无时 `requestInterrupt` 是空操作（`:358-361`）；超时发生在 factory 阶段时 `run()` 返回并删掉 context-window 临时目录（`:493-495`），而之后才创建的句柄无人消费、无人中断。
4. 低优先：`unwrapStructuredOutputForCodeBuddy` 对“有可选 `data` 属性的 schema”返回原样包装（`:110-121`），宿主拿到 `{data: …}` 过不了自己的 schema；`finally` 中的 `rmSync` 清理（`:302,:494`）若抛错会掩盖真实结果/错误。
5. 文档漂移：README 与注释（`src/index.ts:96,170`）仍按 SDK 0.3.310 描述，而依赖已是 `^0.3.313`；对一个 Preview SDK 且包内封装了版本特定的 `data` 包裹兼容逻辑，`^` 范围的实际锁定语义值得警惕（见 P2）。

### 3.3 `advisor-service`

设计上有不少好的部分（host 负责鉴权的强制回调、预算计数用原子 SQL upsert、HTTP 校验相对完整），但预算的“失败关闭”存在系统性缺口：

1. **咨询本身没有 watchdog（高）。** `sendAndWait(..., timeoutMs)` 直接裸 await（`src/advisor-service.ts:408-409`），唯一中止路径是调用方 signal。若 SDK 自身挂住（正是 Copilot runtime 在 `copilot-agent-runtime/src/index.ts:514-516` 记录过的故障模式），`consult` 永久挂起。其后的 `collectSessionUsage` 调 `rpc.usage.getMetrics()` 同样无超时（`:143-144`），可绕过 `timeoutMs`。
2. **Nano-AIU 预算在会计信息缺失时 fail-open（高）。** `persistUsage` 的 fail-closed 分支仅当 `usageSource === "session_rpc"` 且状态不 complete（`:154-160`）。若 RPC 不可用，来源是 `per_call_events`（`usage.ts:72-73`）；若此时 per-call 的 `totalNanoAiu` 也为 `undefined`，则什么都不记（`:162-164`），下一次咨询照常放行——**未知花费无限放行**。这与该包在 `REVIEW-ACTION-PLAN.md` 中“incomplete session accounting fails closed”的自述不符（自述只覆盖 session_rpc 来源）。
3. **不传 `budgetKey` 时计数预算完全不生效（高）。** `reserve()` 仅在 `if (budgetKey)` 时执行（`:338-346`）；只有配置了 Nano-AIU 上限才会强制要求 key（`:268`）。默认的 `maxConsultationsPerRun ?? 5` 在无 key 时形同虚设，且无任何警告。
4. **模型校验失败被永久缓存（中）。** `this.modelValidation` 赋值一次后永不清除（`:114-126`）：一次瞬态的 `listModels` 错误会永久毒化后续 `start()/consult()`；且失败前已消耗一次预算预留（`:338` 先于 `:356`）。
5. **HTTP 层嵌套输入校验缺口返回 502 而非 400（中）。** `conversation`/`context` 在 `http-server.ts:116,122` 未校验即强转；`constraints`/`evidence` 非数组、evidence 条目非对象时在 `.map` 处抛错（`context.ts:32-44`），数值型 `objective` 在 `.trim()` 处抛错（`context.ts:15-19`）；这些都发生在 service 的 try 之外，最终得到笼统 502 和内部 `TypeError` 信息泄露面。
6. **`maxContextChars` 只管渲染后的 context（中）。** `question/currentDecision/alternatives` 不受该上限约束（`:275-285` 只检 context），组装后 prompt 无长度检查（`:388-397`）。直连 API 的调用方（以及 HTTP 调用方在 1MB body 上限内）可注入数 MB 的 prompt/花费。
7. **预算拒绝与 profile 错误不发遥测事件（中）。** 计数/Nano 拒绝在 `:332-346` 于 try 与任何 `emit` 之前返回，profile 错误在 `:293` 抛出，违反其 README（`:122`）“started + 恰好一个终态事件”的契约——恰恰是最需要审计的拒绝路径没有审计记录。
8. **`close()` 与进行中的咨询竞态且可抛错（中）。** `close()` 快照活跃会话后并行 abort/disconnect/delete（`:571-585`），与每个咨询 `finally` 中的同一操作（`:551-555`）、catch 中可能正在跑的用量收集（`:521-524`）竞态；`client.stop()`（`:585`）无保护，抛错即让 `close()` reject 且不可重试（`closed` 已置 true）。若某咨询的 `finally` 卡在 `disconnect()`，条目已从 `activeSessions` 移除（`:552-554`），`close()` 再也看不到它。
9. 低优先：`defaultTimeoutMs`、每请求 `timeoutMs`、推理强度不校验（HTTP 侧上限缺失）；预会话 abort 抛原始 `signal.reason`（可能是非 Error），会话内 abort 返回结构化结果，两种语义不一致；自定义 profile 不能覆盖内置同名 id（`profiles.ts:73-76` 搜索顺序）；`http-server.ts:141` 的 `new URL(...)` 在 try 之外（如 `OPTIONS *` 可使处理器挂起）；`getBudgetKey` 类型上必填但运行时可选调用 `?.`（`:186`），JS 宿主漏传即静默无配额（fail-open，而 `authorize` 漏传至少被 catch 成 401）；`SqliteAdvisorBudgetStore` 在校验 `busyTimeoutMs` 之前已 `new DatabaseSync` 且不关闭（`budget-store.ts:76-84`），且 `chmod 0600` 只覆盖主文件、不覆盖 `-wal`/`-shm`。

### 3.4 三个运行时包的共性问题

- **用量字段三套互不兼容的方言（中）。** Copilot 用 `cachedInputTokens/totalPremiumRequestCost`（`copilot-agent-runtime/src/index.ts:27-51`）、Advisor 用 `cacheReadTokens/premiumRequestMultiplier` 并在求和时改名（`advisor-service/src/usage.ts:23,56`）、CodeBuddy 用 `cacheReadTokens/cacheCreationTokens/totalCostUsd`（`codebuddy-agent-runtime/src/index.ts:28-37`），而契约包 `@saga/agent-contracts` 要求 `cachedInputTokens/cacheWriteTokens/premiumRequestCost` 或带单位的 `providerCost`（`agent-contracts/src/index.ts:264-303`）。把各包用量喂给 `AgentTokenUsageSchema.parse`，Zod 默认会**静默剥掉未知字段**，per-model 与 premium/cost 明细丢失；且契约要求 token 为非负整数（`agent-contracts/src/index.ts:265-296`），而各 normalizer 接受浮点（如 `copilot-agent-runtime/src/index.ts:194-199`），后续 `aggregateAgentTokenUsage` / `AgentTraceRecorder.record` 会直接抛错。`copilot` 的 `percent` 也不设上限（`:496-498` 对契约的 1000 上限）。
- **流量标记误标（低）。** Advisor 与 Copilot 在含 session-RPC 数据时仍标记 `"provider-event"`（`advisor-service.ts:207`、`copilot-agent-runtime/src/index.ts:256`）。
- **全部测试为 fake，从不喂给契约 schema。** Copilot 的 fake 还固化了错误 SDK 契约（见 P0-1）；三个包没有任何测试把其用量输出喂给 `AgentTokenUsageSchema` 或 `@saga/agent-tracing` 的聚合，上述字段丢失/浮点问题因此不可见。真实 SDK 路径（`defaultQueryFactory`/`listModels` 形状/per-call 与 RPC 形状）从未被执行。

## 4. P1：`whole/agent-dreaming` 与 `agent-fact-check` 存储侧

### 4.1 `whole/agent-dreaming`（95/95 测试通过，但有以下中长期风险）

该包是本次审计中工程质量最高的：独立 CI 含打包冒烟、真实 SQLite 而非纯内存 fake、测试覆盖了 lease 抢占、回滚、幂等、跨 scope 隔离等关键不变式。但以下三项高优先级逻辑问题直接影响核心承诺（“自动做梦、记忆可被检索、触发阈值可控”），且现有测试恰好没有覆盖其所在的组合层（`createSqliteCopilotDreaming` 与 `DreamingWorker` 在 `test/` 中零测试）：

1. **单条超大 experience 可永久卡死一个 scope 的全部做梦运行（高）。** 入库对 `content` 无长度上限（`src/sqlite/experiences.ts:17-44`、`evidence.ts:8-41` 仅校验过期时间）；引擎把整批 experience 拼进 prompt（`src/engine.ts:358-361`，只有知识内容在 `:354-357` 被截断），随后在 prompt 超过 `maxPromptChars` 时直接抛错（`:362-368`）。而 experience 按序号升序加载（`experiences.ts:56-58`），最旧一批里若有一条超大记录，每次运行都在检查点推进之前抛错——手动运行永远失败、worker 重试至死信，无截断/跳过/隔离路径。
2. **`createSqliteCopilotDreaming().notifyRecordAppended` 完全绕过触发阈值（高）。** 引擎本身实现了合并与最小新增条数门槛（`engine.ts:83-102`），但组合层把它直接替换为无条件 `engine.runNow(scope)`（`src/copilot-dreaming.ts:89-91`）——每追加一条记录就触发一次模型运行，与 README 宣称的阈值行为（`README.md:229`）相反。另：`start()` 在 `worker.start()` 之前先置 `started=true`（`:83`），调度失败（如 `intervalMs<1000`）后 `started` 悬空，后续通知仍会在从未启动的 worker 上调用 `runNow`。
3. **自动产生的记忆永远升不到 `confirmed`，且模型质量评估被解析后丢弃（高）。** 非人工批准的提交路径把 `add`/`merge`/`supersede` 一律以 `candidate` 入库，`update` 则保留原状态并刷新校验时间（`src/sqlite/review-queue.ts:267-270,278-292,301-304`）；引擎永远走自动提交，从不把提案送入复核队列（`stageProposal` 在 `engine.ts` 中零调用）。`classifyProposal` 质量门（`src/validation.ts:198-221`）虽经 `src/index.ts:4` 导出，却从未被引擎调用，解析出的 `proposal.quality` 与已在构造时校验过的 `autoCandidateThresholds` 均未使用（`engine.ts:412-447`）。后果：引擎自动沉淀的记忆永远停留在 candidate，而常规检索/上下文默认只取 confirmed（`src/sqlite/search.ts:195`、`context.ts:204-207`），实际上“做梦”的成果不可见；反过来，对已 confirmed 记忆的自动 update 会保留 confirmed 并刷新时间戳，与 `prompts.ts:59` 的“重大变更须保持 candidate”规则相悖（`test/evaluation.test.ts:106` 甚至把此行为断言为预期）。引擎内不存在任何 candidate→confirmed 的晋升转移。
4. **默认嵌入提供者依赖未声明的可选包。** `SqliteDreamingStore` 构造时默认实例化 `TransformersJsEmbeddingProvider`（`src/sqlite-store.ts:76`），它在首次使用时动态 import `@huggingface/transformers`（`src/embedding.ts:46`）——该包不在 `package.json` 的 dependencies/peerDependencies 中，消费者只有在真正触发语义检索后才会收到运行时错误。且 memories 层靠**按错误信息子串匹配**（`src/sqlite/memories.ts:108`，`includes('optional @huggingface/transformers')`）来吞掉这个错误并降级为关键词排序——文案一改，降级即失效、整个选择流程抛错；其他嵌入失败（下载、OOM）亦不降级、直接让整次做梦运行失败。`getPipeline` 用 `??=` 缓存了创建 promise（`src/embedding.ts:41-61`），瞬态失败会被永久缓存、毒化进程内该提供者。
5. **读路径上惰性回填向量、逐条串行嵌入且无界扫描（中）。** `loadMemories` 固定 `LIMIT 10000` 忽略调用方 limit（`src/sqlite/memories.ts:71-86`），随后对取回的每条记忆串行 `index()`（`:93-97`）、再对至多 20 个查询做向量搜索（`:98-105`），而来源引用/时近排序只看 SQL 截断后剩余的记忆——排在 1 万名开外的相关记忆不可见；`SqliteVectorIndex.search` 把某 scope+provider 的**全部向量载入内存**做 O(N·D) JS 余弦（`src/retrieval.ts:74-86`，SQL 无 LIMIT），又不与 `memories` 表联查状态，已归档/被取代的向量仍会命中——`remove()` 在 `src/` 中零调用者；向量维度无上限。包内有 bench 但无规模阈值告警。
6. **Worker 与调度器的组合缺陷（中，均为代码路径确认）**：`DreamingWorker.runOnce` 认领任务时不按 `options.scopes` 过滤（`src/worker.ts:48-49`→`scheduler.ts:61-85` 无 scope 谓词），共享 DB 上会认领别 scope 的任务、运行失败并烧掉其 `attempts` 直至死信；引擎在租约被占时返回 `undefined` 的“跳过”被 worker 当成功处理并调 `complete()`（`worker.ts:60-62`），而一次性任务的 `complete()` 是删行（`scheduler.ts:98-99`）——任务还没执行就消失了；`claim()` 只设租约不增 `attempts`（`scheduler.ts:73-74`，仅 `fail()` 时增），worker 在认领后崩溃（被杀/OOM）的任务 `attempts` 永远为 0、租约过期即可被无限重认领，死信永不触发；`tick()` 硬编码 1 秒轮询、空闲时也执行 `BEGIN IMMEDIATE…COMMIT`（`worker.ts:80-90`、`scheduler.ts:65,75`），每 worker 每秒一次写事务与业务写入争锁；`tick()` 结束后无条件 `this.active = undefined`（`worker.ts:85-86`）可在其停机窗口内被一次新的 `start()` 覆盖、产生双轮询循环。`DreamingWorkerOptions.batchSize` 是从未被读取的死选项（`worker.ts:8`）；`schedule()` 的 `ON CONFLICT(id) DO NOTHING`（`scheduler.ts:55-58`）使重复调度新参数被静默忽略。
7. **批内提案一致性与排序缺陷（中）**：记忆提案用批前快照校验目标集合且从不随批内 `add` 更新（`engine.ts:411-418`），第二个指向刚创建记忆的提案必被拒；知识提案则更新集合（`:468-477`）——同批两条管线的行为不一致；`archive` 提案携带的 `relationships` 被静默丢弃（`review-queue.ts:252-261`）。FTS 分数被钳制饱和（`1 + min(1, |bm25|·10000)`，`search.ts:138,171,206`）：bm25 量级普遍远大于 0.0001，于是几乎所有 FTS 命中分数恒为 2.0，相关性区分塌陷为日期/重要度决胜；CJK 命中最高 1.0，弱拉丁词命中可压过完美 CJK 命中。`buildFtsQuery` 只保留 `[A-Za-z0-9_]+`（`search.ts:16-20`），带重音字母/希腊/西里尔词在 MATCH 前即被丢弃；CJK 字符集不含平假名/片假名与谚文（`:22-33`，知识侧还复制了一份，历史侧第三份却包含假名）——日语假名查询在主搜索失败、在历史评分却成功。`parseResult` 的 `importance` 经 `Math.max/min` 后 `NaN` 仍可穿透进 NOT NULL 列；模型返回的数组规模/元数据大小无上限（`validation.ts:43-51,112,122`）。
8. **主入口把重型实现全部再导出，子路径隔离形同虚设（中）。** `src/index.ts:5-14` 从主入口再导出 `SqliteDreamingStore`、`CopilotDreamingRuntime`、`SqliteDreamingScheduler`、向量索引等；`sqlite-store` 拉起 `node:sqlite`（`src/sqlite/database.ts:3`、`SqliteRow = Record<string, any>`）。于是在非 Node 环境、或只想用纯类型/engine 的消费者导入主入口都会被迫加载 SQLite 实现；而 `package.json` 里专门设计的 `./sqlite`、`./copilot`、`./scheduler` 子路径本应避免这一点（其 CI 冒烟还专门断言主入口与子路径是同一类，进一步固化了耦合）。更根本的是授权面：`assertDreamingAuthorized` 仅被遗留复核队列使用，`SqliteDreamingStore` 的全部方法（含搜索、建上下文、upsertMemory、directives）只接受裸 `scope` 字符串、无 actor 参数（`src/types.ts:512-539`）；`upsertMemory` 对 `authority:'user-explicit'` 的保护只是“新值不能降级”，调用方自称 user-explicit 即可覆盖显式记忆，且无状态/重要度/溯源校验（`memories.ts:29-50,135-156`）。
9. **迁移机制脆弱（中）。** `src/sqlite/database.ts:92-182` 用一长串 `CREATE TABLE IF NOT EXISTS` + 手工 `ensureColumn` 拼凑 schema，最后无条件 `PRAGMA user_version=10`（`:182`）——从不读已有版本、用旧代码开新数据库被静默降级、启动 DDL 不在事务内；`manifest_knowledge_update` 每次打开都先 `DROP TRIGGER` 再重建（`:169-170`），并发进程恰在间隙写入时丢失 manifest 失效标记；仅补六列、其余漂移不处理；`ensureColumn` 把表名/列名拼进 SQL（`:131-133`，内部常量暂无注入面）。`PRAGMA synchronous=NORMAL`（`:91`）意味着已_ack_的 append 在断电时可能回滚（原子性保留、持久性不保证）——fact-check 那边用的是 `FULL`，两包耐久等级不一致且均未向消费者声明。
10. **不安全的类型兜底与校验强度不均（中）。** `decode<T>` 即 `JSON.parse(...) as T`（`database.ts:13`），`mapMemory` 等断言 `row.status` 等列类型（`:33-35`），数据库现旧版/手改数据即以错型流出；`default` 的 `demoteExpiredEvidencePages` 只处理 500 行（`knowledge.ts:63,99-103`）而 `listPages` 查询 `status='active'` 时无过期证据过滤，超 500 页过期时余下者仍被当 active 返回（`:183-189`）；`validatePageInput` 不禁止保留元数据键，模型可在 draft 上写入 `evidenceExpiryRequiresReview:true` 自我成为维护优先的“过期草稿”并满足高置信修订/作废的准入（`knowledge.ts:105-119,340-399`）；完全空白保存的幂等检查在证据校验之后，证据过期后重存无变化内容也会抛错，与 README 的幂等承诺相悖（`:134-143`）；`search()` 在无直接命中时提前返回、跳过参数校验（`:555-564`）。`recordContextFeedback` 不从数据重算上下文 hash、也不比对调用方声称的修订号与 DB 的真实 `updated_at`（`sqlite-store.ts:288-316`），伪造 feedback 可污染 `evaluateMemoryQuality` 评分。
11. **事务不可嵌套且无文档警示（中）。** `transaction()` 以无条件 `BEGIN IMMEDIATE` 开头（`database.ts:192-203`），`scheduler.ts:65` 的 `claim()` 同理且 catch 无条件 `ROLLBACK`（`:82`）：外层事务中调用它会把外层一并回滚；若回调是 async，事务会在回调 settle 前就 COMMIT，误用无任何守卫（类型系统也不拦），全包测试与类型检查均不覆盖 test 文件（见 §5.4）。
12. **秘密过滤只覆盖直达指令路径（中）+ 提示层风险（低）**：`detectUserMemoryDirective` 对疑似秘密静默返回 `undefined`（`src/user-directives.ts:49-52`），README 随之指示将其作为普通 experience 记录（`README.md:123-124`），后续不经任何秘密扫描即进模型提案；denylist 漏裸 `token`、`Bearer …`、`sk-…`、AKIA 密钥、英文 “private key/seed phrase”（`user-directives.ts:50`、`directives.ts:29` 两份重复）。`prompts.ts` 的防护主要靠结构化校验（做得较好：知识侧用 JSON 渲染优于同类小包的 Markdown 拼接），但 Copilot adapter 把系统提示与用户数据拼进同一字符串发给 SDK（`src/adapters/copilot.ts:255-263`），且 `clientOptions` 在 `mode:'empty'` 之后展开、宿主配置可重新启用工具（`:332-335`）。

### 4.2 `agent-fact-check` 存储与 Python 子包

1. **TS 与 Python 两套图谱管线并行维护、无一致性保障（中）。** `python/` 子包（`pipeline.py` 505 行等，合计约 940 行源码）实现 Anthropic Cookbook 风格的实体/关系抽取，与 TS 侧 `src/graph.ts`（106 行）+ 审计管线概念重叠；Python CI（`.github/workflows/fact-check-graph.yml`）仅在 `python/**` 变更时触发，TS 侧改语义不会出现跨语言金样比对。且 Python 子包不在 npm tarball 的 `files` 中（`package.json` 的 `files: ["dist", "README.md"]`），其发布方式（pip 本地安装）与包内其他部分完全脱节。更具体地，跨语言交接已经断裂：Python 节点 id 是 `类型::规范名` 形式（`python/src/fact_check_graph/pipeline.py:179`），TS 侧 `relationAssertionsFromGraph` 把 `edge.source/target` 原样当主/宾语且忽略节点的 `name` 属性（`src/graph.ts:3-6,79-81`）——喂入真实 Python 输出会得到 `PERSON::Alice` 之类永远对不上 claim 实体名的前缀主语，而 TS 测试以手造的纯名 id 掩盖了这一点（`test/graph.test.ts:10-31`）；Python `Relation` 模型没有 TS 契约期望的 `polarity/directional/single_valued/value/unit/valid_from/valid_to/period/scope`（`python/src/fact_check_graph/models.py:21-33` vs `src/graph.ts:12-21`），依赖这些字段的方向/数值/范畴检测对 Python 来源的边永远不触发；Python 的 `content_sha256` 返回裸十六进制、TS 全仓是 `sha256:` 前缀（`pipeline.py:25-26` vs `src/storage/trust-sources.ts:14-15` 与 `audit.ts:394` 的正则），跨语言复制哈希后字符串比对失败；Python 边的键在 `build_graph` 与 `load_graph_json` 中可被同键覆盖而静默丢边、畸形 JSON 抛裸 `KeyError` 而非结构化错误、实体消解失败被裸 `except Exception` 吞掉后悄然降级为单例（`pipeline.py:164-172,290-308,497-504`）；评估指标的空集语义两边相反（TS 为 `null`，Python 为 `0.0`）。当前没有任何 Python→TS 的端到端夹具。
2. **主入口再导出全部实现并自带子路径，双轨并存（中）。** `src/index.ts:342-360` 用 11 条 `export *` 把 audit、evaluation、graph、workers、consistency、source-lineage、**storage/sqlite**、**workers/copilot**、trust-sources、challenger、storage/trust-sources 全部摊进主入口；与此同时 `package.json` 又给 `./sqlite`、`./copilot-worker`、`./challenger`、`./storage/trust-sources` 定义了子路径。结果：任何只使用类型/纯域逻辑的消费者都会被连带加载 `node:sqlite` 与 Copilot SDK 适配（且后者当前还导入着不存在的 `@github/copilot-sdk`，见 P0-1），子路径隔离的意义被抵消，前端/edge 环境下主入口不可用——连 README 的最小用例 `calculateCagr` 也无法在 Node<22.13/非 Node 运行时使用（`README.md:94`）。文档自相矛盾亦在此：`README.md:104` 称本包“对 Copilot SDK 等无依赖”，而 `package.json:44` 硬依赖 `@microsoft/copilot-sdk`（对照 dreaming 把它做成可选 peer 是正确示范）。
3. **SQLite 存储层手写 JSON 解析并强转（中）。** 与 dreaming 的 `decode<T>` 同类问题：`loadAudit()` 以 `JSON.parse(...) as AuditLedger` 不校验地恢复（`src/storage/sqlite.ts:188-190`），损坏/旧版数据以错误形状进入校验器并在深处以 `TypeError` 爆炸（见下条 F3）。且 `readonly db: DatabaseSync` 是公开句柄（`sqlite.ts:36`），宿主可绕过全部不变式直接写库；`putArtifact` 先插入审计行（`:91`）后做不可变性检查（`:93-100`），被拒绝的复用会留孤儿行；库文件 `chmod 0600` 在 WAL 创建之前且不覆盖 `-wal`/`-shm`（`:52-53`），与 dreaming 同类。“制品存储”无包含/符号链接检查：`readArtifact` 直接 `path.join` 数据库里的 `relative_path`（`:117`，唯一屏障是事后哈希比对），`putArtifact` 写文件前不做 `lstat`（`:74-88`）——与同包 trust-sources 逐级校验的严格形成强烈反差。Schema 固定 `CREATE TABLE IF NOT EXISTS`、无 `user_version` 与迁移（`:54-62`），未来加列对旧库静默不生效。
4. **`audit.ts` 单文件 1,255 行、且校验器存在多类系统性绕过（中–高）——这是 P0-3 回归之外更深的问题。** 校验器声明了自己最核心的四类检查却从未实现：脚本比对 `AuditIssueCode`（`audit.ts:271-314`）与实际 `issue(...)` 调用发现 `missing_block_locator`、`missing_claim_source_text`、`no_evidence_without_search`、`passage_source_mismatch` 四码从未被发出。具体地：
   - **主路径缺失（F1）**：claim 的“无相关证据”只校验裁决须为 `unverifiable`（`audit.ts:641-643`），从不校验是否真的做过检索；而关系路径有此检查（`:796-799`）。测试 `audit.test.ts:282-289` 正是断言该码——此断言与当前校验器不可能同时成立，这独立解释了 P0-3 中 `requires a completed search before recording no relevant evidence` 的失败。于是一个 `completed` 审计可以对普通优先级 claim 以 `searches: []` 完成“无证据”结论（反向检索检查 `:644-651` 只覆盖 critical/high 或显式标记者）。
   - **门禁可被伪造字段绕过（F4）**：`validateAuditLedger` 对 `schemaVersion`、`status` 枚举、`auditId`、`createdAt/completedAt` 可解析性、裁决 `verdict/confidence/mode` 允许集、各类 `supersedes*` 链均不校验——`status: "COMPLETED"`（或任意非 `completed` 字符串）即可跳过几乎全部“已完成”门槛（`:384,870,912,1220-1239`），而 `saveAudit` 仅依赖这个校验器（`sqlite.ts:141-146`）。对比之下 reasoning-issue 的 supersedes 链是校验过的（`:564-569`），说明遗漏是覆盖不均而非有意省略。
   - **裁决绑定错位（F5/F6）**：裁决方向检查用的是该 claim 的**全部**证据链而非评估所引用的段落（`:944-966`）——评估只引反对段落、只要另有一条无关的 supports 链存在即可通过 `supported`；关系的 `outdated`/`misleading` 裁决根本没有方向检查；已完成审计的定位符检查只遍历 claim 证据链（`:912-927`），关系/挑战/可信度/论证/推理议题用到的段落无需稳定定位符；来源捕获检查同样未覆盖可信度、论证根基、推理议题与实体身份所用段落（`:870-903` vs `:469-476,548-555,710-712,748-774`）。
   - **校验器对畸形 JSON 崩溃而非返回 issues（F3）**：它被定位为“智能体组装账本的门禁”（`README.md:49`），却对类型声称必填的字段无保护直解 `.trim()`（`:346,658-662,703,727,817,1027,1194` 等）；JS/JSON 调用方省略任一即得到 `TypeError` 栈而非结构化的 `AuditValidationResult`。现有测试夹具全是类型完备的 TS 对象，除一处 `delete` 外几乎不测畸形形状。
   - **可信度与挑战的选择不可复核（F7）**：挑战者选取只按传入的 `decisions` 重算、从不核对决策覆盖 `collectChallengeCandidates()` 的全集——省略一个 critical claim 即可过关；`material_risk` 决策只存 `riskReason?: string`（`challenger.ts:20-26`），校验器无法复算严重度，宿主可任意编造理由选靶。同一目标的重复挑战评估不被拒绝。
   - **谱系环与快照哈希（F8/S2）**：来源谱系只查直接父级存在（`:861-865`）与标签一致性，`A↔B` 环可通过；辅助函数（`source-lineage.ts:12-25`）遇环返回空且把（可能不完整的）结果缓存，长链无限递归栈溢出。快照哈希以插入顺序的 `JSON.stringify` 计算（`trust-sources.ts:124-129`）——任何键序变化（排序序列化、Python 往返、不同顺序的展开赋值）都会让语义相同快照被判 `trust_source_snapshot_invalid`。
   - **一致性审查不重算（F9）**：`validateConsistencyReview` 只查发现项的 id/目标/文档，不查 `kind` 是否与 `compareCrossDocumentAssertions()` 的实际输出一致（`consistency.ts:366-382`），伪造发现项可落库；解析校验的段落集合把所有钉住账本的段落合并成一个集合，另一账本的同名段落 id 可冒充本账本的解析证据（`sqlite.ts:231-237`）；`supersedesResolutionId` 从不校验。
   - **Copilot worker 的静默数据损坏（F11）**：`src/workers/copilot.ts:76-79` 对包括 `Uint8Array` 的一切输入走 `TextDecoder` 有损解码后再喂模型，而审计哈希（`:70-74`）却是对原始字节的——溯源哈希证明了模型从未见过的字节；`timeoutMs` 仅转发给宿主端口、worker 自身不强制执行；`deleteSession` 失败被静默吞掉；catch 假设 `error` 是对象（`throw null` 会在 `:128-140` 再抛）；真失败的 work item 会因其部分 `inputHashes` 而让任何含其计划的账本校验失败（`workers.ts:140-144`），属“诚实失败者被惩罚”。
   - 可信源评审是读-改-写的 lost-update 竞态（`storage/trust-sources.ts:224-244`：两进程并发评审同得 revision N+1、后 rename 者胜、先者的人审静默消失）；该库除空字节外对大小、标签/范围数组、字段长度、元数据体量全无上限，`get()` 还会在 `reviewHistory:[null]` 时以解引用崩溃替代预期的“元数据无效”错误，且 `get()/list()` 从不验内容哈希（只有 `readContent/snapshot` 验）——被篡改内容可作为可信元数据列出（`:96-196`）。更讽刺的是它的构造函数先 `mkdirSync(recursive)`（`:89`）再做 `assertDirectory` 符号链接检查（`:90-91`），符号链接目录被跟随后创建目录才抛错；且 `lstat` 检查与按路径 `readFileSync` 之间存在 TOCTOU 换文件窗口，无 `O_NOFOLLOW` 配套。
   - 挑战者提示词的启发式可被绕过/误触发（F13）：`EXPLICIT_CHALLENGE` 无词边界，“unchallenging”也命中（`challenger.ts:244`）；中文禁用分支的 `(?:…|不).{0,10}(?:挑战…)`（`:245`）把“这不是挑战”这类描述句也当作禁用；显式请求一次选全部目标且无上限（`:328`）。
   - 这印证了结构性判断：单文件的多职责校验器 + 以全类型夹具做唯一测试基线，使得“规则收紧”必然伴随大面积回归（P0-3）且无法定位到具体规则。应按校验域拆分并为每个 issue 码配最小夹具，修复以此为门槛；从未实现的四个 issue 码要么实现要么删码，不可让文档承诺与实际检查不符地长期存在。

## 5. P2：跨包一致性与打包基线

### 5.1 `package.json` / `tsconfig` 模板不一致（结构性）

18 个包至少存在以下维度上的随机差异（由脚本全量核对）：

| 维度 | 现状 |
|---|---|
| `files` 字段 | 7 个包没有（contracts、knowledge、memory、rules、state-machine、copilot-runtime、markdown-workflow）→ tarball 失控（见 P0-4） |
| `engines` | 4 个包缺失（contracts、eval、skill、structured-output）；其余 `>=22.13`；dreaming `>=24.15.0` |
| `exports` 形态 | 3 个包是裸字符串 `./dist/index.js`（eval、skill、structured-output），无 `types` 条件、无 `main`，靠相邻 `.d.ts` 兜底；其余用 `{types, import}` 对象。全部包纯 ESM（CJS 消费者无任何说明） |
| `@types/node` devDep + `tsconfig.types:["node"]` | 只有约一半包两者齐备（advisor、explorer、skill、stage-cache、tracing、codebuddy）；`agent-fact-check` 两者皆无却使用 `node:crypto/fs/path/url/sqlite`——本地构建错误里大半是 `Cannot find name 'node:*'`，其“可构建”依赖根目录提升（hoisting）的 `@types/node`，在隔离安装下必挂 |
| `tsconfig` | `agent-contracts` 不继承根 `tsconfig.base.json`，自带一份缺少 `declarationMap/sourceMap/verbatimModuleSyntax` 的配置；memory/rules/state-machine 的 `rootDir` 错误（P0-4）；explorer 声明 `types: ["node", "react"]` 但它是浏览器 UI 包 |
| 测试脚本 | 多数 `tsx --test test/*.test.ts`；eval/skill/structured-output 用 `test/**/*.test.ts`（在无 globstar 的 `sh` 中 `**` 退化为 `*`，嵌套测试目录一旦出现即漏测）；contracts 用 `tsx test/contracts.test.ts` 直跑文件（不走 `--test` 发现机制）；fact-check 有额外的 `evaluate` 脚本；stage-cache 独有 `prepare` |
| 隔离可构建性 | 多数包未声明 `typescript`/`tsx` devDeps（例：tracing 只声明 `@types/node`）却在脚本中调用 `tsc`/`tsx`，仅靠根 workspace 提升才能运行；只有 stage-cache 两者齐备。且各包 `typecheck/build` 的 `tsconfig.include` 只有 `src/**`——**测试文件从不做类型检查**（`tsx --test` 只转译不校验），这正是 `@github/copilot-sdk` 测试导入漂移能长期存活的技术原因 |
| 版本 | 除 contracts/tracing 的精确 `0.1.0` 锁定、knowledge/markdown-workflow/dreaming 的 `0.2.0` 外其余皆 `0.1.0`；依赖版本漂移：`@types/node` 有 `^26.6.1`（codebuddy）与 `^26.6.6` 两档；explorer 的 peer 范围 `react>=18/antd>=5` 与 dev 实际装的 `react ^19/antd ^6` 不是同一代（见 §6.3） |

建议：写一个仓库级检查脚本（或模板）统一 `files`/`engines`/`exports`/`types`/测试 glob，并纳入 CI——这类问题靠人肉评审不可持续。

### 5.2 构建编排靠“字母序 + 根 hook”兜底

- `@saga/agent-tracing` 依赖 `@saga/agent-contracts`（`package.json` 中精确锁定 `0.1.0`），而 contracts 的产物经 workspace symlink 以 `exports`→`dist/` 形式被引用。干净 clone 上单独对 tracing 跑 `typecheck/test` 会因 contracts 的 `dist/` 不存在而失败；维护者用根 `package.json` 的 `pretest`/`pretypecheck`（仅构建 contracts）打了补丁，但**按包独立命令**（各包 README 与 advisor CI 采用的形式）仍不可靠。没有 TS project references / composite，也没有声明式构建顺序——`npm run build -ws` 的顺序恰好是字母序使 contracts 先于 tracing，纯属巧合。
- 根 `verify` = build → typecheck → test 三段全量 `-ws`；任一包失败时 npm 仍继续后续包（见本地实测），但整体退出码为失败——只是输出噪音大、定位慢。

### 5.3 Node 版本承诺与实际不符

- 多数包声明 `engines.node >=22.13` 并使用 `node:sqlite`（tracing、fact-check sqlite、advisor budget store、dreaming 全系）。`node:sqlite` 在 Node 22/24 仍是实验性 API，测试运行时实际打印 `ExperimentalWarning: SQLite is an experimental feature`（dreaming 测试输出可证）。 Node 22 完全没有被 CI 覆盖（只有 Node 24 + 每周 26），`engines` 的下界是未经验证的承诺。
- `@types/node ^26` 与 CI 的 Node 24/26 运行时错位：类型层面可能出现的 API 在运行时不存在，反之亦然。
- dreaming 要求 `>=24.15.0`，而本地 Node 24.14.1 却可正常安装与测试通过——`engines` 实际只产生警告（无 `engine-strict`），承诺与校验不一致。

### 5.4 CI / 工程基线缺失

- 无 lint、无 formatter、无 coverage 配置（仓库内无 eslint/prettier/biome 配置；两条 grep 均为空）。
- 无 `npm audit` 门禁：本地对根依赖树审计为 **1 critical**（`cross-spawn`，经 Copilot SDK 链引入，Windows 命令注入 GHSA-ghv9-86vm-4v8m 等）。生产依赖里有此传递漏洞时，CI 却不检查。
- `advisor-service` 有专属 workflow（`.github/workflows/advisor-service.yml`）与根 CI 重复执行同一组命令，浪费分钟数并制造两处门禁口径。反之根 CI 不覆盖：pack 冒烟（dreaming 除外）、Python 子包（仅其自身路径触发）、真实 SDK 集成、无 Node 22、测试文件的类型检查。
- 测试的覆盖面与“已确认缺陷”严重不匹配：dreaming 中恰好承载高优先级问题的组合层（`DreamingWorker`、`createSqliteCopilotDreaming`）在 `test/` 中零测试（仅引擎级 `notifyRecordAppended` 有一测），单连接 `:memory:` 是全部 SQLite 测试的形态（无一例双进程并发：lease 抢占、checkpoint、manifest、知识版本均未测）；migration 只有一张合成 v2 库且不断言 `user_version` 与新旧版本互开；知识检索测试只断言存在/隔离，不断言排序（正是 FTS 分数饱和掩盖排序崩坏的原因）；fact-check 无符号链接/并发评审/键序变化/体积上限测试，worker 仅 2 测、图测试以手造 id 掩盖了跨语言断裂（X1）。结论：不能以“95/95 通过”推断 dreaming 核心承诺成立，也不能以“其余包全绿”推断其行为正确。
- 直接推 main 的工作流（最近历史多为“文档/测试”微提交与 `ddddd`）使得 P0 问题在无评审、无门禁的环境下进入主干；`advisor-service/REVIEW-ACTION-PLAN.md:49-50,69` 本身也标注“最新代码无 CI 运行覆盖、3 项修复未经复验”且至今未勾销。

## 6. P2/P3：逐包问题清单（其余包）

> 说明：本节按包列出已确认或高度可信的问题；若某包无条目，表示本次审计未发现其功能性缺陷（不等于无风险）。

### 6.1 `agent-contracts`（基础契约包）
- 同 §5.1：唯一不继承 `tsconfig.base.json` 的包；缺 `engines`、`files`、license；`main` 写 `dist/index.js`（无 `./` 前缀，与其余包不齐）；测试脚本不走 `--test`。
- 契约层只有 Zod schema、没有共享 normalizer，导致各运行时包重复实现字段映射且彼此不一致（见 §3.4）。建议在此包提供唯一的 `normalize*Usage` 并让三个运行时包复用（或明确接受方言并在 contracts 中声明适配函数）。
- **校准逻辑存在可绕过的漏洞（已复现，中）**：`src/index.ts:206-232` 的 `calibrateClaimStatus` 对数字入参不做来源校验（`calibrateClaimStatus(2, 'supported')` 直接返回 `'supported'`，origin 检查被绕过）；`{source:'doc-a'}` 与 `{uri:'doc-a'}` 会被计为两个独立来源从而凑满 `'supported'`；无证据的 `'contradicted'` 被静默降级为 `'unknown'` 而非报错。作为“可信度”契约的根基，这类宽松语义会把错误结论合法化。
- 多数 id 字段是无 `.min(1)` 的 `z.string()`（空 id 可通过，`:5-90`）；`AgentTokenUsage` 允许 `input+output ≠ total` 且 `percent` 上限为 1000（`:286-302`）；schema 非 strict、未知键静默剥离，与 knowledge/memory/rules 的 `.strict()` 形成相反的兼容性政策，跨包传参行为不可预测。

### 6.2 其余小包的共性：绿灯测试掩盖真实缺陷
- **极薄的包是否值得独立发布**：`agent-structured-output` 仅 35 行（围栏提取 + `JSON.parse` + `schema.parse`，且提取器本身已坏，见 §6.6）、`agent-eval` 82 行、`agent-state-machine` 38 行（且是 markdown-workflow 运行时的子集，后者 README 自己也承认 workflow 已足够）、`agent-rules` 63 行压缩单行风格（与同仓其余包的可读性基线严重不一致）。每个包都要背负 `package.json`/`tsconfig`/README/构建/发布成本，却只有 2–3 项测试；可考虑合并为一个 primitives 包，或在修复 P0 后逐个写明真实消费者。
- **校验路线不统一**：contracts/knowledge/memory/rules/skill/structured-output 用 Zod；dreaming 与 fact-check 存储层用手写断言 + `as` 强转（dreaming `decode<T>`、fact-check sqlite 读取）；markdown-workflow 为手写 parser（合理）但错误类型混用 `Error`/`TypeError` 无统一层级。全仓 Zod v4 债务亦普遍：已弃用的 `z.string().datetime()` 遍布（zod 4.6.7 已标 `@deprecated`）、单参 `z.ZodType<T>`（knowledge `:102`、structured-output `:22`、rules `:7`）把输入/输出类型混为一谈。
- **几乎没有任何包消费同仓兄弟包**：对全部 `src/` 树做 `@saga/*` 导入扫描，唯一的仓内依赖是 `agent-tracing → agent-contracts`。其余 17 个包名义上是“公共库家族”，实际互不相识——所谓的契约统一只停留在文档层（explorer 还自带平行的 `ModelCallUsage`/`ContextEvent` 模型，`agent-context-explorer/src/model.ts`）。
- **同步文件系统 API 遍布服务端路径**：全仓 `*Sync(` 调用 111 处（fact-check 47、dreaming 33、codebuddy 16 等）。桌面/CLI 场景可接受，但 advisor 的 HTTP 服务与各 runtime 的事件循环会被同步 IO 阻塞；至少应在 README 中声明“不可在高并发 HTTP 宿主中直接使用”或提供 async 变体。
- **错误类型混乱**：全仓 `throw new Error` 252 处（dreaming 159、advisor 31、fact-check 27），几乎不区分可重试/不可重试/校验失败；上层只能靠错误信息字符串做判断（dreaming 嵌入降级即此例）。建议引入少量结构化错误基类（带 `code` 字段）。

### 6.3 `agent-context-explorer`
- **peer 范围与实际开发代际不符（中）**：`peerDependencies` 写 `react>=18, antd>=5, @ant-design/x>=2`，devDependencies 实际使用 `react ^19.3.1, antd ^6.7.1`，且 `@types/react ^19`。消费者按 peer 下限装 React 18/antd 5 时，源码中的现代 API 用法大概率无法通过类型检查——这是一个未声明的实际最低版本。另：该包是需要渲染的 React 组件库，但 peer 中**没有 `react-dom`**，文档也未说明宿主需自行提供渲染器。
- **测试只覆盖纯逻辑，不覆盖渲染（中）**：`test/*.test.ts` 仅含 normalize/session/adapters 三层逻辑测试；`.tsx` 组件（`ContextDebugger.tsx`/`ContextExplorer.tsx`，使用 antd 组件与 `@ant-design/x` 的 `Bubble`）没有任何渲染/快照测试，构建仅靠 `tsc`。antd 主版本升级（如 5→6）时这部分最先坏、也最晚被发现。
- 主入口 `src/index.ts` 把组件与纯逻辑一并 `export *`，让只想要 normalize 的消费者连带引入 React/antd（与 §4.2 同类问题）。
- **已复现的运行时缺陷（中–高）**：适配层对不认识的内嵌快照形状做非空断言（`agent-trace-adapter.ts:72,313` 的 `snapshotOf(...)!`），`snapshotOf` 返回 `undefined` 时以 `TypeError: Cannot read properties of undefined (reading 'usage')` 崩溃；`normalizeContext` 对 ISO 字符串型 `created` 字段调用 `toISOString()` 抛 `RangeError`、对毫秒时间戳则误算年份（`normalize.ts:109`）；系统提示拼接误用字面量 `\\n\\n`（源码含双反斜杠，`normalize.ts:83`，已逐字节核实），输出里带可见的反斜杠字符；`diffContext` 对含 `BigInt` 的元数据直接崩溃、对 `NaN`/`Infinity` 与 `null` 不加区分（`diff.ts:2-5`）。契约允许的 `estimated` 用量来源在适配层被静默丢弃（`agent-trace-adapter.ts:27` vs `agent-contracts/src/index.ts:301`）。

### 6.4 （空号说明）

记忆/知识/上下文的多重实现与 schema 分叉问题统一在 §6.10 论述，此处不重复。

### 6.5 `agent-tracing`（脱敏与健壮性是本包的最大风险）

以下均已本地复现：

- **脱敏可被驼峰/复数键名绕过（高）**：`SECRET_KEY` 正则（`src/index.ts:63`）要求 `token` 前后是 `_`/`-` 分隔符，于是 `accessToken`、`authToken`、`sessionToken`、`tokenValue`、`tokens`、`api key`、`passwd` **全部原样入trace**（仅 `api_key`、`password` 被正确脱敏）；自由文本中的 `token=…`、`sk-…`、`Authorization: Basic …` 也不脱敏（只处理 `Bearer`，`:64`）。该正则还在 explorer 里复制了一份（`agent-context-explorer/src/normalize.ts:3`），两处必须同步修。
- **公开 store 完全绕过脱敏与限额（高）**：脱敏只存在于 `AgentTraceRecorder.record`（`:397-402`），而 `InMemoryTraceStore.append` / `SqliteTraceStore.append` 是公开 API，直调即可把 `{api_key: 'RAWSECRET'}` 原样持久化（本地已复现）。下游的 explorer 等包若直写 store，脱敏承诺即失效。
- **循环引用使 recorder 崩溃（高）**：`redactValue`（`:66-75`）递归无循环检测，自引用 `data` 对象直接 `RangeError: Maximum call stack size exceeded`，且 `serialize` 的 try/catch 根本来不及执行——以 trace 记录毒化业务是很容易触发的误用形状。`Date` 对象被序列化成 `{}`、`bigint` 原样存入却让返回事件的 `JSON.stringify` 后续抛错而 `payloadComplete:true`，内存 store 与 SQLite 往返行为不一致。
- **NaN 预算选项静默失效（中）**：构造器对 `maxPayloadBytes` 用 `Math.max(1, Math.floor(NaN))` 得 `NaN`（`:388-389`），此后每个载荷都变成空预览的 `payloadOmitted`；`Infinity` 则等于无限。没有像 stage-cache 那样的有限性校验。
- `__proto__` 作为模型名时按模型聚合条目被静默吞掉（`byModel[model]=…` 突变累加器原型，`:151-164`；未构成全局 `Object.prototype` 污染，但聚合结果错误）；内存查询返回浅拷贝，外部修改会回写存储（`:211-212`）；`runSpan` 在任务成功后若完成事件写入失败，成功结果被异常替换、时间偏移使 `durationMs` 为负时 completion 事件直接被 schema 拒绝（`:433` 起）；时间戳按字符串排序/过滤，ISO 时区偏移与 `Z` 混用时错序（`:211,344`）；SQLite 的 WAL 旁文件（`-wal`/`-shm`）从不设权限、主 DB 的 `chmod 0600` 在文件创建后才执行存在竞态窗口（`:223,226,267`）。

### 6.6 `agent-structured-output`（35 行的包，核心正则已坏）

- **围栏 JSON 正则被双重转义（高，已复现）**：`src/index.ts:5` 的正则字面量写的是 `\\s`/`[\\s\\S]`（双反斜杠，逐字节核实），匹配的是字面 “`\s`” 文本而非常规空白。围栏的 JSON 数组 ```` ```json [1,2] ``` ```` 解析时把反引号混入“JSON”而报错；围栏对象仅靠“大括号切片”回退路径偶然可用。`dist/index.js:4` 带有同一缺陷。修复后必须补围栏数组/对象/无语言标记/含散文文本四类用例。
- 大括号切片回退对“散文含花括号再给真 JSON”和多对象文本均失败，无输入大小上限；非字符串运行时输入让 `raw.match` 直接抛原始 `TypeError` 且无类型提示（中）。

### 6.7 `agent-knowledge` / `agent-memory` / `agent-context`（已复现缺陷三连）

- **`agent-knowledge`**：CJK 双字切分跨越标点/句子边界（查询 `据源` 可命中文档 `数据。源头`，`src/index.ts:230-236`），切分字符集还漏了假名、谚文与增补平面汉字，单字查询（如 `a`）零命中（中）；**`search()` 返回的每个命中都无条件携带 `restrictedContent`（高）**——只有走 `render(..., 'public')` 才隐藏，宿主若把 hits 直接喂给模型即泄漏受限内容（`:216`）；目录对象与命中共享 `tags/metadata/sources` 引用，外部修改命中即污染目录状态（`:153`）；`limit: NaN` 得零命中、`Infinity` 得无界（`:186`）；空查询带标签过滤也返回空；每文档每查询重算词袋，无索引（`:201`）。
- **`agent-memory`**：**NaN 预算 = 无限预算（高，已复现）**——`Math.max(1, Math.trunc(NaN))` 得 `NaN`，两处预算比较恒为 false（`src/index.ts:153-154`），`maxItems: NaN` 本地复现为 3/3 条全量纳入；重复 id 的记录被双双保留且不报告省略（`:165-178`）；模型提案的 schema 从不强制 `status='candidate'`，`status:'confirmed'` 的提案可干净通过（`:64-85`），直接违背本包 README 的“宿主不得信任模型自升 confirmed”规则——而 dreaming 那边恰恰强制了 candidate（两套实现的语义分叉的最具体例证，见 §6.10）。
- **`agent-context`**：去重在预算裁剪之前进行，被选中的“赢家”重复项若超预算，败者不会被递补，两者俱失（`assemble-context.ts:276-305` 对 `:337` 起，本地复现 90 字赢家在预算 20 下被省略而 4 字败者也遭丢弃）；分项优先级均为有限时求和仍可溢出为 `Infinity`，比较器作差得 `NaN` 导致顺序未定义（`:133,266,151-152`）；每个可选候选都全量重排重测一遍文本，无条目/总长上限，可被构造为 CPU/内存型 DoS（`:337-354`）。

### 6.8 `agent-rules` / `agent-state-machine` / `agent-eval`（小包的语义错误）

- **`agent-rules`**：缺失的事实可满足否定型谓词 `neq`/`notIn`（`src/index.ts:28,34`，本地复现守卫条件被绕过——这是规则引擎里最危险的静默放行）；有序比较只对数字有效，ISO 日期字符串 `gt` 同类比较恒为 false（`:29-32`）；`eq` 用 `===` 使 `NaN` 永不相等、对象按引用；规则树递归无深度上限，深层嵌套 JSON 规则可使栈溢出；模板渲染把对象打成 `[object Object]`，路径读取可沿原型链（`{{__proto__}}` 已复现）。
- **`agent-state-machine`**：构造时不校验定义、`validateStateMachine` 对重复转移返回空错误且放行“从终态迁出”的转移、`can()` 在终态时撒谎返回 true（`src/index.ts:18-21,30`，均已复现）；`definition` 是可变公开引用，调用方可在任意两次调用之间改写状态/转移/上下文。
- **`agent-eval`**：零 grader 的用例会被判为通过并计入 `passedCases`（`src/index.ts:48`，已复现 `passedCases=1, grades:[]`）；任一 grader 抛错使该用例整体在 `Promise.all` 中被拒绝、无部分结果；`pass`/`score` 无范围校验。

### 6.9 `agent-skill` / `markdown-workflow` / `document-core` / `agent-stage-cache`

- **`agent-skill`**：空 frontmatter、带 BOM 的文件均被拒绝（`src/index.ts:31-34`，已复现）；discovery 是全有全无：任一子目录（如隐藏目录 `.foo/`）无有效 `SKILL.md` 即使整批发现失败（`:62-73`）；符号链接指向的 skill 目录被静默跳过；跨目录同名 manifest 不查重；重复 YAML 键抛未包装的 `YAMLParseError`，合并键 `<<` 不展开（`:43`）；`hasWorkflowDefinition` 把代码围栏/注释里的 `@flow` 也算命中，与 markdown-workflow 的判定口径不一致。
- **`markdown-workflow`**：**代码围栏中的示例被当成真实 DSL（高，已复现）**——行循环没有围栏状态跟踪（`:237-239` 的正则、`:250-310` 的主循环），围栏里的 `## @task fake` 会变成真节点（任何在文档里引用工作流写法的用户都会触发）；含 frontmatter 时行号系统性偏移（脱敏后重新编号，LF 源第 11 行报为第 6 行），CRLF 格式的 frontmatter 因要求 `\n` 而不被剥离（`:168-170,201`）；路由前的散文行（`Note: …`）会被当作未知属性吃掉；自动推进遇 A↔B 循环时静默停滞、两节点却都被标 completed 且不发 issue（`:489`）；重复 `start` 行后者静默覆盖；ASCII-only 的 id 字符集使 unicode/CRLF 的节点定义悄然变正文。
- **`document-core`**：源页 id 可重复时产出同 id 页面（非相邻重复页 1 → 两个 `pdf-1:0`，`pagination.ts:132`）；单段超长必然突破 `maxChars` 属设计使然但与预算契约命名冲突；全仓 UTF-16 长度预算对 CJK/emoji 有偏差（与 §6.7 的 context 包同类，dreaming 的 context builder 还另有一套 token 估计——四套互不兼容的字符预算）；标题截断可切断代理对（`:45-46`）。
- **`agent-stage-cache`**：在实现扎实（同机锁、原子重命名、语义校验、manifest）的同时保留了本包**最高危的未修问题——符号链接逃逸（中高，代码层确认，未对真实 FS 做逃逸复现）**：`resolveOutputPath` 是纯词法路径检查（`src/index.ts:74-83`），`runDir` 内的符号链接子目录可让 `outputFile` 写出根目录，`atomicWrite`（`:86-95`）会跟随；与之对照，fact-check 的 trust-sources 是逐级 `lstat` 拒符号链接——两包应互换经验；从磁盘读出的 manifest 条目未做校验即可注入（`:181-186,268-273`，含原型链解析 `toString`）；锁的过期判断信同一主机 PID 存活，PID 复用会让锁永不回收、且“已建锁文件未写 owner”的崩溃窗口要等 24 小时才过期（`:107-131`）；`atomicWrite` 无 `fsync`，断电可能丢失“已落盘”的检查点；指纹在执行前先覆写（`:256`），失败运行会留下与 manifest 不一致的状态；`stage-events.jsonl` 只追加无轮转（`:209-211`）。`prepare` 脚本使该包成为唯一不会打出空 dist 的小包，值得推广。

### 6.10 记忆/知识/上下文的多重实现（架构债）

同一概念在仓库里有两套（事实级三、四套）实现，且已在数据模型层分叉。`whole/README.md` 的独立性规则使 dreaming 不得依赖小包（其 `DECISION.md:9-24,104-112` 有明确论证），这本身合理；问题是分叉无人登记、消费者无从选择：

- **记忆 schema 不兼容**：小包的 `memoryType` 是 `episodic|semantic|procedural`（`agent-memory/src/index.ts:9`），dreaming 是 `fact|preference|goal|constraint|knowledge|behavior-pattern|ongoing-context`（`whole/agent-dreaming/src/types.ts:4-6`）；小包把生命周期（active|archived）与状态（candidate|confirmed|superseded）分开（`:5,12`），dreaming 把归档折进 status（`types.ts:62`）；关系种类小包用下划线（`:41-43`）、dreaming 知识链接用连字符（`types.ts:93-94`）、dreaming 记忆关系甚至是自由字符串（`types.ts:76`）。两边数据不可直接互迁。
- **知识包存在隐私回退**：小包的 `KnowledgeContent {public, restricted}` 有显式渲染模式（`agent-knowledge/src/index.ts:27-33,151,222-227`），dreaming 的知识页正文是无分级的单字符串、搜索命中与上下文渲染均全文返回（`types.ts:102`、`src/sqlite/knowledge.ts:623-632`、`src/sqlite/context.ts:316-335`）——按直觉把小包条目迁过去即把受限内容泄进模型上下文；提案操作集亦不兼容（小包无 `create`/`supersede`）。
- **上下文组装是第四套语义**：小包按显式 `dedupeKey` 去重、Markdown 拼接（`agent-context/src/assemble-context.ts:169-201,274-302`），dreaming 按归一化全文内容去重、JSON 记录渲染、另有 `reservedUnits`/`maxItems` 语义（`context.ts:29-31,44-76,405-415`）。再加上 `document-core` 的分批/分页，四套字符预算互不兼容——“预算”在仓库里没有统一定义。
- 判断逻辑亦有三套平行引擎：`agent-rules` 的事实求值、markdown-workflow 的 `completeWhen` 求值、fact-check 审计的内嵌规则，与号称底层原语的 `agent-state-machine` 均无代码级关系。

建议补一条 ADR：二选一——(a) 明确小包是契约唯一源、dreaming 改为适配/生成其类型；或 (b) 明确小包降级为 dreaming 的类型子集并给出迁移口径与弃用时间表。在裁决前至少在两边 README 互相声明“与对方不兼容、不可混用”。

## 7. 文档漂移（P3，但会持续误导消费者）

- 根 `README.md` 包核对表**缺 `@saga/agent-contracts` 一行**（它被 tracing 以精确版本依赖、却在“当前 package”清单中隐身，只有依赖列一笔带过）。
- 根 README 依赖列仍写 `@github/copilot-sdk`（P0-1）；CodeBuddy 版本在正文 `^0.3.310`（`README.md:370`）与 `package.json` 的 `^0.3.313` 不一致；“Context assembly”一节在 `README.md:410` 与 `:415` **重复出现两次，且前一篇的“先不实现、后续候选”结论与后一篇的“已提供 `@saga/agent-context`”自相矛盾**（明显是两批改动直接拼接、未合并）。
- `whole/agent-dreaming` 文档宣称独立可用，却未声明默认嵌入所需的 `@huggingface/transformers` 可选依赖（§4.1-1）；其 `files` 含不存在的 `LICENSE` 与内部文档（P0-5）。
- `packages/advisor-service/REVIEW-ACTION-PLAN.md:49-50,69` 的未勾销项（“无 CI 复验、3 项修复未经验证”）与当前状态不符（本地复测已 35/35），文档时效无人维护。
- 根目录 `架构设计.md` 以对话口吻开头（“是的。结合你现在的…”），是聊天记录直接落盘，非可维护的设计文档；`PATTERNS.md` 质量较好但与 18 个包的后续增补（advisor/tracing/explorer 等）未做同步。
- 相对链接总体健康（22 份关键 README 的相对链接全量检查为 0 断裂），值得肯定；问题主要在事实性陈述过期而非链接腐烂。

## 8. 做得好的部分（避免误伤）

- `whole/agent-dreaming`：独立 CI 含隔离消费者打包冒烟；测试用真实 SQLite 覆盖 release/lease/回滚/幂等/跨 scope，是全仓测试质量最高的包。
- `advisor-service`：HTTP 服务强制 host 鉴权回调、预算键约定“不信任客户端”、计数预算的原子 SQL upsert、模型白名单的前置拒绝，安全意识明显高于平均水平；本报告 §3.3 的问题多为其完备性边界而非设计缺失。
- `agent-fact-check` 的 trust-sources 设计（逐级目录校验、拒符号链接、原子写 + 权限 0600/0700、内容哈希复核）本身是全仓最严格的路径处理范式——可惜实现有 P0-2 的常量缺失。
- `agent-stage-cache` 的并发与完整性测试、`codebuddy-agent-runtime` 对“超时发生在 query factory 前”的竞态测试（其测试中最扎实的一段）都是好的范例。注意 stage-cache 自身仍有符号链接逃逸面（§6.9），其“好”限于锁/原子写/校验三面。
- `whole/agent-dreaming` 的存储层不变式测试（lease 抢占、回滚、幂等、跨 scope）是全仓最扎实的一批——§4.1 的高优先级问题全数位于测试未覆盖的组合层而非存储层，这正是“好测试被用错了地方”而非“没有好测试”的例证。

## 9. 整改路线图（按优先级）

**P0（立刻，本周内）**

1. 完成 SDK 改名：`copilot-agent-runtime`、`agent-fact-check` 的 src/test 改导入 `@microsoft/copilot-sdk`；同步修正 `copilot-agent-runtime` 的 `session.rpc.usage.getMetrics` 路径与其 fake；改根 README 依赖列。用一次真实 `npm ci && npm run verify` 全绿作为完成判据，并以该次运行替代“字母序巧合”。
2. 补齐 trust-sources 的 `TRUST_LEVELS`、`SOURCE_KINDS`（建议在 `src/trust-sources.ts` 中定义并导出 readonly 数组，storage 层导入并派生类型），使该包的 4 项测试变绿。
3. 对 fact-check 审计校验器做逐条语义裁决（25 项失败清单逐项标注“校验器误杀 / 夹具过期 / 预期过期”），修正对应一侧并补交 each-issue-code 的最小夹具；在裁决完成前冻结该包的校验规则变更。
4. 修复 tarball：3 个 `rootDir` 错误包改 `rootDir: "src"`（或改 exports 指向 `dist/src/index.js`，推荐前者）；7 个无 `files` 包补 `files: ["dist", "README.md"]`；19 个含 dreaming 的包统一加 `prepack` 构建；顺手删除 dreaming `files` 中的虚构 `LICENSE` 与内部文档条目（或补真实 LICENSE）。
5. 在根 CI 增加 pack 冒烟矩阵：对全部包执行 `npm pack` 后在临时消费者中 `import` 主入口与每个子路径断言可达（可复用 dreaming workflow 的现成脚本模式）。

**P1（本迭代）**

6. 统一包模板并加检查脚本：`files`/`engines`/`exports.types`/`LICENSE`/`@types/node`+`types:["node"]`（需要 Node API 的包）/统一测试 glob/`prepack`；无法统一者须在 README 说明原因。引入 lint（建议 biome 或 eslint+prettier 二选一）、coverage 门槛（先 baseline 后逐步提升），CI 增加 `npm audit`（先处理 `cross-spawn`）。
7. 切割主入口的过度再导出：fact-check 与 dreaming 主入口停止 `export *` 泄漏 SQLite/Copilot/HTTP 实现（保留子路径）；explorer 主入口拆分逻辑与组件子路径。切勿在同一次变更中同时改导出面与行为。
8. advisor 预算 fail-closed 补齐：无 `budgetKey` 时若配置了任一预算须在构造期报错；`per_call_events` 来源且 `totalNanoAiu` 缺失时按 fail-closed 处理（或显式配置放行并记录）；模型校验失败不得缓存拒绝结果；为 `consult` 与 `getMetrics` 补 watchdog。
9. copilot runtime 补齐：`timeoutMs` 覆盖排队/getMetrics/setModel、`AbortSignal` 入参、非超时错误也 abort、参数校验、`start` 失败停 client；codebuddy：schema 任务无结构化输出时失败、回调异常隔离、清理逻辑不掩盖主错误。
10. 引入真实 SDK 的夜间集成冒烟（Copilot/CodeBuddy 各一条最小路径），fake 保留用于单元层；adapter 测试必须以契约 schema（`AgentTokenUsageSchema`）反向验证各 normalizer 输出。
11. 小包缺陷快修包（均已复现，改动面小）：structured-output 围栏正则去转义 + 补围栏数组用例；tracing 脱敏正则改为键名分段匹配（驼峰/复数/空格形态）并同步 explorer 副本、公开 store 入口强制走脱敏、循环引用与 `Date`/`BigInt` 安全序列化、预算 finite 校验；memory/rules/knowledge/context/tracing 的 `NaN`/`Infinity` 策略入参校验；memory 提案强制 `candidate`；knowledge 命中默认不携带 `restrictedContent`（显式 opt-in）；rules 否定谓词在事实缺失时不放行；state-machine 的 `can()`/重复转移校验；eval 零 grader 用例判失败；contracts `calibrateClaimStatus` 来源校验；markdown-workflow 围栏状态跟踪 + 行号保真 + 自动推进环检测；explorer 快照断言改判空降级、`\\n\\n` 字面量、时间戳解析；stage-cache 输出路径解析后做包含检查（`realpath`）并拒符号链接。如将来考虑合并极薄包，须在本轮修复之后再议。
12. dreaming 三项高优先级修复（见 §4.1-1/2/3）：超长 experience 的截断/跳过策略与 poison 恢复路径（checkpoint 必须能越过坏记录）；组合层恢复引擎的阈值合并门槛并补 `DreamingWorker`/`createSqliteCopilotDreaming` 的组合层测试；二选一调和“自动确认”语义——要么接入已实现的质量门（`classifyProposal`+阈值）实现有据可依的自动晋升，要么明示 candidate 仅为暂存并提供引擎内晋升转移（当前自动 update 保留 confirmed 的不对称行为须改正）。另修：worker 按 scope 认领、lease-busy 不得删除未执行任务、`attempts` 随认领递增、1 秒空转写事务改读查询、FTS 分数归一化与排序测试、向量搜索联`memories` 状态联查与 `remove()` 接线、迁移读版本+事务化、秘密过滤覆盖普通 experience 路径、反馈记录从 DB 重算绑定。
13. fact-check 校验器硬化（见 §4.2-4）：先决定四个从未实现的 issue 码的去留并实现 claim 侧 `no_evidence_without_search`；`status`/`verdict`/`schemaVersion` 等顶层与枚举字段入校验；裁决方向检查改绑评估所引段落；`loadAudit` 与校验器入口做形状校验（畸形输入返回 issues 而非抛错）；快照哈希改规范 JSON（键排序）；评审加文件锁/CAS；worker 二进制输入改为保真传递（文本化须显式声明并调整哈希口径）；制品存储补包含/符号链接检查与 `db` 句柄封装。Python↔TS 以端到端金样收敛 id/哈希/字段（§4.2-1）。

**P2（规划）**

14. 用量归一收敛到 `@saga/agent-contracts`（唯一 normalizer + 明确的单位/取整规则），三个运行时包与 dreaming/explorer改为复用或生成适配；消除三方言。
15. 记忆/知识/上下文多重实现的 ADR 裁决（见 §6.10）；fact-check TS/Python 共用金样夹具（同一输入 → 同一摘要输出断言，含跨语言 id/哈希/字段的端到端用例，见 §4.2-1）。
16. 结构化错误类型（`code`+可重试性）、存储层拒绝 `JSON.parse as T`（改 Zod 或写显式映射校验）、dreaming 向量检索改为 SQL 侧预筛 + 分页、嵌入错误改类型化错误码替代字符串匹配、迁移改事务化 + `user_version` 校验、事务实现 savepoint 支持嵌套。
17. 补 Node 22 的 CI 矩阵（或收紧 `engines` 下界到实测过的版本）；`@types/node` 与运行时对齐到同一大版本系列。

## 附录 A：复现命令

```bash
# 根门禁（HEAD 上失败：agent-fact-check 与 copilot-agent-runtime 构建失败）
npm run verify

# 逐包测试（仅以下两个失败）
npm test --workspace=@saga/agent-fact-check          # 83 pass / 25 fail
npm test --workspace=@saga/copilot-agent-runtime     # ERR_MODULE_NOT_FOUND @github/copilot-sdk

# whole（通过）
cd whole/agent-dreaming && npm run typecheck && npm test && npm run build

# 发布产物核查（对每个包）
npm pack --workspace=@saga/<pkg> --dry-run

# 依赖安全
npm audit --omit=dev   # 1 critical: cross-spawn（传递依赖）
```

## 附录 B：关键证据索引

| 现象 | 证据位置 |
|---|---|
| SDK 改名未同步导入 | `packages/copilot-agent-runtime/src/index.ts:4`、`packages/agent-fact-check/src/workers/copilot.ts:2`；提交 `4c93fbe` 只改 5 个 `package.json` 与 lockfile |
| 旧式 usage 路径 | `packages/copilot-agent-runtime/src/index.ts:105` vs `packages/advisor-service/src/advisor-service.ts:137-139` |
| 未定义常量 | `packages/agent-fact-check/src/storage/trust-sources.ts:31,104,172,188` |
| tarball 实测 | `npm pack --dry-run` 全量结果（见 §2 P0-4 表） |
| advisor 预算 fail-open | `packages/advisor-service/src/advisor-service.ts:154-164,268,338-346` |
| dream­ing 嵌入字符串匹配降级 | `whole/agent-dreaming/src/sqlite/memories.ts:108`、`src/embedding.ts:46-51` |
| 审计回归窗口 | 提交 `9198e0d`（只改 `src/audit.ts` 未改测试）与 2026-11-29 一组同名 `fix(fact-check)` 提交 |
| 从未实现的校验码 | `AuditIssueCode` 声明于 `packages/agent-fact-check/src/audit.ts:271-314`；脚本比对全部 `issue(...)` 调用，`no_evidence_without_search` 等四码零发射 |
| dreaming candidate 永不确认 | `whole/agent-dreaming/src/sqlite/review-queue.ts:267-304`（非人工批准恒 candidate、update 不含 status 列）+ `classifyProposal` 在 `src/engine.ts` 零调用 |
| dreaming 阈值绕过 | `whole/agent-dreaming/src/copilot-dreaming.ts:89-91` 直调 `runNow`，覆盖 `engine.ts:83-102` 的合并门槛 |
| 围栏正则双转义 | `packages/agent-structured-output/src/index.ts:5`（逐字节 `0x5c 0x5c`；围栏数组复现失败，见 §6.6） |
| tracing 脱敏绕过 | `packages/agent-tracing/src/index.ts:63`（本地复现：`accessToken`、`sessionToken` 原样落盘；公开 store 直写绕过脱敏） |
| NaN 无限预算 | `packages/agent-memory/src/index.ts:153-154`（本地复现：`maxItems: NaN` 时 3/3 全纳入） |
| stage-cache 符号链接（代码层确认） | `packages/agent-stage-cache/src/index.ts:74-95` 纯词法包含检查 + 跟随符号链接的原子写 |
