// 检查注册表。顺序即报告顺序：先数据自洽，再连通性，再电气。
import * as ch00 from './ch00-self.mjs';
import * as ch11 from './ch11-dangling.mjs';
import * as ch06 from './ch06-rail.mjs';
import * as ch07 from './ch07-derating.mjs';

export const checks = [ch00, ch11, ch06, ch07];

/**
 * @param {object} graph
 * @returns {{results: {meta:object, findings:object[], stats:object}[], findings: object[]}}
 */
export function runAll(graph) {
  const results = [];
  for (const check of checks) {
    const { findings, stats } = check.run(graph);
    results.push({ meta: check.meta, findings, stats });
  }
  const findings = results.flatMap((r) => r.findings);
  const order = { error: 0, warn: 1, info: 2 };
  findings.sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));
  return { results, findings };
}
