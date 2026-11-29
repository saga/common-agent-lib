import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  evaluateFactCheckCases,
  type FactCheckEvaluationCase,
  type FactCheckEvaluationObservation,
} from '../src/index.js';

interface CaseFile {
  schemaVersion: 1;
  description: string;
  cases: FactCheckEvaluationCase[];
}
interface ObservationFile {
  observations: FactCheckEvaluationObservation[];
}

const casePath = resolve('fixtures/evaluation/cases.json');
const observationPath = process.argv[2];
if (!observationPath) {
  console.error('Usage: npm run evaluate -- <observations.json>');
  console.error('Expected format: { "observations": [ ...FactCheckEvaluationObservation ] }');
  process.exitCode = 2;
} else {
  const caseFile = JSON.parse(readFileSync(casePath, 'utf8')) as CaseFile;
  const observationFile = JSON.parse(readFileSync(resolve(observationPath), 'utf8')) as ObservationFile;
  if (caseFile.schemaVersion !== 1 || !Array.isArray(caseFile.cases) || !Array.isArray(observationFile.observations)) {
    throw new Error('Unsupported evaluation dataset or observation file shape.');
  }
  const report = evaluateFactCheckCases(caseFile.cases, observationFile.observations);
  console.log(JSON.stringify(report, null, 2));
  if (report.failures.length > 0) process.exitCode = 1;
}
