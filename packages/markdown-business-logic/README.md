# @saga/markdown-business-logic

独立的业务逻辑规格 Markdown parser / validator。

## 目的

将遗留系统反向工程得到的业务逻辑整理为可阅读、可审查、可供程序消费的 Markdown 规格，并解析为稳定的 TypeScript Definition。

它与 `@saga/markdown-workflow` 是两个完全独立的 package：

- `markdown-workflow` 描述 Agent 如何推进任务。
- `markdown-business-logic` 描述遗留系统实际上执行什么业务规则。
- 本包不依赖 Workflow、Agent Runtime、Zod 或其它内部 package。

## DSL

一个文件包含一个 `@logic` 根定义，以及若干业务 block：

```markdown
---
schemaVersion: 1
kind: business-logic
---

## @logic account-interest
name: 账户利息计算
domain: account

根据账户余额和计息周期计算应计利息。

## @process interest-accrual
title: 利息计提流程
status: documented
source: src/interest.cbl#CALCULATE-INTEREST
document: docs/interest-specification.pdf#page=4

1. 读取账户余额。
2. 检查账户状态。
3. 计算利息并保存结果。

## @rule eligible-account
title: 账户必须有效
status: observed
evidence: source: src/interest.cbl#CHECK-ACCOUNT

只有有效账户才能计提利息。

## @calculation daily-interest
title: 日利息
status: inferred

公式说明、精度和舍入规则写在这里。

## @state account-status
title: 账户状态
status: documented

| 当前状态 | 条件 | 下一状态 |
|---|---|---|
| pending | 审核通过 | active |

## @entity account
title: 账户

| 字段 | 业务含义 |
|---|---|
| balance | 账户余额 |

## @scenario normal-account
title: 正常账户
status: unknown

Given 账户有效
When 执行计息
Then 生成利息记录
```

支持的 block：

| Block | 表达内容 |
|---|---|
| `@process` | 业务流程和处理顺序 |
| `@rule` | 业务规则和判断条件 |
| `@calculation` | 计算公式、精度和舍入说明 |
| `@state` | 业务状态和状态转换 |
| `@entity` | 业务实体和字段语义 |
| `@scenario` | 正常、边界和异常场景 |

## 状态与证据

每个 block 可声明一个状态：

- `observed`：从现有代码直接观察到。
- `documented`：现存业务文档明确描述。
- `inferred`：根据代码或上下文推断。
- `confirmed`：已经过业务负责人确认。
- `conflict`：代码、文档或不同来源之间存在冲突。
- `unknown`：尚未掌握足够信息。

证据使用可重复的属性：

- `source: src/program.cbl#PARAGRAPH-NAME`
- `document: docs/specification.pdf#page=12`
- `data: schema/account.sql#accounts.balance`
- `evidence: other: <reference>`

每条证据都会保留 Markdown 原始行号。状态是记录来源认知的标签，不是本包对事实真实性的裁决。

## API

```ts
import {
  parseBusinessLogicMarkdown,
  parseAndValidateBusinessLogic,
  validateBusinessLogic,
} from '@saga/markdown-business-logic';

const parsed = parseAndValidateBusinessLogic(markdown);

if (parsed.issues.length > 0) {
  // 交由调用方展示和处理结构问题
}

const definition = parsed.definition;
```

主要 API：

- `parseBusinessLogicMarkdown(markdown)`：Markdown 转结构化 Definition。
- `validateBusinessLogic(definition)`：检查重复 ID、空引用等结构问题。
- `parseAndValidateBusinessLogic(markdown)`：解析并执行结构校验。

代码围栏中的内容不会被解释成 DSL；block 正文中的表格、Given/When/Then、公式或伪代码均作为 Markdown 原样保留。本包不定义第二套表达式语言，也不推断公式含义。

## 边界

本包只负责 Markdown、结构化 Definition 和结构校验，不负责：

- 解析 COBOL、C++ 等源代码（由语言 Parser / Tree-sitter 工具负责）。
- 自动判断业务语义是否正确。
- 业务规则执行、表达式求值或状态机运行。
- 目标语言代码生成和测试执行。
- Evidence 文件存储、来源可访问性和人工审批。

调用方可以将 Definition 作为后续代码生成、测试生成和迁移审核的输入。正式迁移前，应由应用自己的审核流程决定哪些规则已经确认。
