// 检查注册表。顺序即报告顺序：先数据自洽，再连通性，再电气。
import * as ch00 from './ch00-self.mjs';
import * as ch11 from './ch11-dangling.mjs';
import * as ch01 from './ch01-bom.mjs';
import * as ch03 from './ch03-attrs.mjs';
import * as ch06 from './ch06-rail.mjs';
import * as ch07 from './ch07-derating.mjs';
import * as ch08 from './ch08-address.mjs';
import * as ch09 from './ch09-pullup.mjs';

// 顺序：数据自洽 → 文档一致性 → 连通性 → 电气
export const checks = [ch00, ch11, ch01, ch03, ch06, ch07, ch08, ch09];

/**
 * @param {object} graph
 * @returns {{results: {meta:object, findings:object[], stats:object}[], findings: object[]}}
 */
export function runAll(graph, ctx = {}) {
  const results = [];
  for (const check of checks) {
    const { findings, stats } = check.run(graph, ctx);
    results.push({ meta: check.meta, findings, stats });
  }
  const findings = results.flatMap((r) => r.findings);
  const order = { error: 0, warn: 1, info: 2 };
  findings.sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));
  return { results, findings };
}
