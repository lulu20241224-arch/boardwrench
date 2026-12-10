// CH-11 悬空网络与单引脚连接。
// 判据：器件一个网络都没进 → 完全未连接；网络只有 1 个引脚 → 断开。
// 这两类都是"打样回来不工作"的直接原因，误报面很小。
import { pinEvidence } from '../util/evidence.mjs';

export const meta = {
  id: 'CH-11',
  title: '悬空网络与单引脚连接',
  why: '器件没接任何线，或一条网络只连了一端，实物上就是断的。',
};

export function run(graph) {
  const findings = [];
  let evaluated = 0;
  // 几何还原的置信度。v2 工程按坐标吸附重建，覆盖率通常不到 100%，
  // 这时"器件完全未连接"可能是还原不全造成的，不能直接判成必须修。
  const coverage = graph.pinCoverage ?? 1;
  const lowConfidence = coverage < 0.95;

  const push = (severity, subject, reason, evidence, suggestion, fp) =>
    findings.push({ checkId: meta.id, severity, title: meta.title, subject, reason, evidence, suggestion, possibleFalsePositive: fp });

  // 1. 器件完全未连接
  for (const c of graph.components) {
    evaluated += 1;
    if (c.nets.length === 0) {
      push(
        lowConfidence ? 'warn' : 'error',
        `器件 ${c.designator} 完全未连接`,
        `该器件在本页网表中没有出现在任何网络里，引脚全部悬空`,
        [
          { file: graph.file, line: c.line, text: `器件 ${c.designator}（${c.parttype || '无型号'}）` },
        ],
        '在原理图里把它的引脚连到网络；若不打算贴，标 DNP 或从 BOM 移除',
        (lowConfidence
          ? `本页引脚坐标覆盖率只有 ${(coverage * 100).toFixed(0)}%，可能是几何还原不完整，先用客户端确认`
          : '若该器件只在另一张图页上使用，本页报错属于误报（跨页连接不体现在单页网表里）'),
      );
    }
  }

  // 2. 网络引脚数不足
  for (const net of graph.nets) {
    evaluated += 1;
    if (net.pins.length === 0) {
      push(
        'error',
        `网络 ${net.name} 没有任何引脚`,
        '网络存在但没有连到任何器件引脚',
        [{ file: graph.file, line: net.line, text: `网络 ${net.name}` }],
        '删除该网络，或把它连到实际引脚',
      );
      continue;
    }
    if (net.pins.length === 1) {
      const only = net.pins[0];
      push(
        'warn',
        `网络 ${net.name} 只连了 1 个引脚`,
        `只连到 ${only.ref}-${only.pin}，另一端没有连接，实物上是断的`,
        [
          { file: graph.file, line: net.line, text: `网络 ${net.name}` },
          pinEvidence(graph, only, only.raw),
        ],
        '确认另一端是否漏连；若该网络故意只连一端（如测试点），可忽略',
        '若另一端在另一张图页上，单页网表看不出跨页连接，可能误报',
      );
    }
  }

  return { findings, stats: { evaluated, notEvaluated: 0 } };
}
