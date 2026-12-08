// CH-01 BOM 与原理图位号不一致。
// 判据是"本页这个位号要贴，但 BOM 里没有"——这是真漏配。
// 反过来"BOM 有、本页没有"只报 info：多图页工程里那是正常现象。
import { indexByDesignator } from '../format/bom.mjs';

export const meta = {
  id: 'CH-01',
  title: 'BOM 与原理图位号不一致',
  why: '原理图上要贴的位号在 BOM 里找不到，采购和贴片就会漏掉这个器件。',
};

export function run(graph, ctx = {}) {
  const findings = [];
  const push = (severity, subject, reason, evidence, suggestion, fp) =>
    findings.push({ checkId: meta.id, severity, title: meta.title, subject, reason, evidence, suggestion, possibleFalsePositive: fp });

  const bom = ctx.bom;
  if (!bom) {
    return {
      findings,
      stats: { evaluated: 0, notEvaluated: graph.components.length, note: '未提供 BOM' },
    };
  }

  const bomIndex = indexByDesignator(bom);
  const bomSet = new Set(bomIndex.keys());
  const wanted = graph.components.filter((c) => c.inBom && c.designator);
  let evaluated = 0;

  // 1. 原理图要贴，BOM 里没有
  for (const c of wanted) {
    evaluated += 1;
    if (!bomSet.has(c.designator)) {
      push(
        'error',
        `BOM 里没有位号 ${c.designator}`,
        `原理图里 ${c.designator}（${c.parttype || '无型号'}）标记为进 BOM，但 BOM 中找不到这个位号`,
        [
          { file: graph.file, line: c.line, text: `器件 ${c.designator}（${c.parttype || '无型号'}）` },
          { file: bom.file, line: 1, text: `BOM 共 ${bom.items.length} 行，${bomSet.size} 个位号` },
        ],
        '确认 BOM 是否是同一张图页导出的；若是，补上该位号',
        '若 BOM 由另一张图页导出，会误报。检查 BOM 与网表是否同一页',
      );
    }
  }

  // 2. BOM 有、本页没有 —— 只是提示
  const pageSet = new Set(graph.components.map((c) => c.designator));
  const extras = [...bomSet].filter((d) => !pageSet.has(d));
  if (extras.length > 0) {
    push(
      'info',
      `BOM 里有 ${extras.length} 个位号不在本页`,
      `${extras.slice(0, 8).join('、')}${extras.length > 8 ? ' 等' : ''} 在 BOM 中，但本页网表里没有`,
      [{ file: bom.file, line: 1, text: `多出的位号：${extras.slice(0, 12).join(',')}` }],
      '多图页工程里正常；若本页就是全部，说明 BOM 与原理图不同步',
      '多图页工程的 BOM 含其他页位号，属正常',
    );
  }

  // 3. 数量与位号个数不符
  for (const item of bom.items) {
    evaluated += 1;
    const qty = Number(item.quantity);
    if (Number.isFinite(qty) && qty !== item.designators.length) {
      push(
        'warn',
        `BOM 第 ${item.line} 行数量与位号个数不符`,
        `数量写 ${item.quantity}，但位号列有 ${item.designators.length} 个：${item.designators.join(',')}`,
        [{ file: bom.file, line: item.line, text: `数量 ${item.quantity} / 位号 ${item.designators.join(',')}` }],
        '重新导出 BOM；数量错会导致多贴或少贴',
      );
    }
  }

  return { findings, stats: { evaluated, notEvaluated: 0 } };
}
