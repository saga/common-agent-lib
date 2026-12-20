import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseAndValidateBusinessLogic,
  parseBusinessLogicMarkdown,
  validateBusinessLogic,
} from '../src/index.js';

const markdown = `---
schemaVersion: 1
kind: business-logic
---

## @logic account-interest
name: 账户利息计算
domain: account

描述：根据账户余额和计息周期计算应计利息。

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

```business-expression
interest = balance * annualRate / annualBasis
## @rule this-is-an-example
```

金额精度为两位小数。

## @scenario normal-account
title: 正常账户
status: unknown

Given 账户有效
When 执行计息
Then 生成利息记录
`;

test('解析业务逻辑根定义和不同类型的 block', () => {
  const result = parseAndValidateBusinessLogic(markdown);

  assert.equal(result.issues.length, 0);
  assert.ok(result.definition);
  assert.equal(result.definition.id, 'account-interest');
  assert.equal(result.definition.name, '账户利息计算');
  assert.equal(result.definition.domain, 'account');
  assert.deepEqual(
    result.definition.blocks.map((block) => block.type),
    ['process', 'rule', 'calculation', 'scenario'],
  );
});

test('抽取来源引用并保留正文 Markdown', () => {
  const result = parseBusinessLogicMarkdown(markdown);
  const process = result.definition?.blocks.find((block) => block.id === 'interest-accrual');
  const calculation = result.definition?.blocks.find((block) => block.id === 'daily-interest');

  assert.equal(process?.evidence.length, 2);
  assert.deepEqual(process?.evidence[0], {
    kind: 'source',
    reference: 'src/interest.cbl#CALCULATE-INTEREST',
    line: 15,
  });
  assert.ok(calculation?.body.includes('## @rule this-is-an-example'));
  assert.ok(calculation?.body.includes('interest = balance * annualRate / annualBasis'));
});

test('代码围栏中的 DSL 示例不会生成真实 block', () => {
  const result = parseAndValidateBusinessLogic(markdown);
  assert.equal(result.definition?.blocks.some((block) => block.id === 'this-is-an-example'), false);
});

test('缺失根定义、未知 block、未知属性和非法状态会报告问题', () => {
  const missing = parseBusinessLogicMarkdown('## @rule r1\nstatus: observed');
  assert.ok(missing.issues.some((issue) => issue.code === 'missing-logic'));

  const parsed = parseBusinessLogicMarkdown(`## @logic demo
## @decision decide
## @rule r1
unsupported: value
status: ready
`);
  assert.ok(parsed.issues.some((issue) => issue.code === 'unknown-block'));
  assert.ok(parsed.issues.some((issue) => issue.code === 'unknown-attribute'));
  assert.ok(parsed.issues.some((issue) => issue.code === 'invalid-status'));
});

test('重复 block ID 和重复根定义会报告问题', () => {
  const parsed = parseBusinessLogicMarkdown(`## @logic demo
## @rule same
status: observed
规则一。
## @rule SAME
status: documented
规则二。
## @logic another
`);

  assert.ok(parsed.definition);
  assert.ok(validateBusinessLogic(parsed.definition).some((issue) => issue.code === 'duplicate-block'));
  assert.ok(parsed.issues.some((issue) => issue.code === 'duplicate-logic'));
  assert.ok(parseAndValidateBusinessLogic(`## @logic demo
## @rule same
## @rule SAME
`).issues.some((issue) => issue.code === 'duplicate-block'));
});

test('CRLF frontmatter 保留原始源代码行号', () => {
  const crlf = [
    '---',
    'kind: business-logic',
    '---',
    '',
    '## @logic demo',
    '',
    '## @rule a',
    'status: observed',
    '规则正文。',
  ].join('\r\n');

  const result = parseAndValidateBusinessLogic(crlf);
  assert.equal(result.definition?.blocks[0]?.line, 7);
});
