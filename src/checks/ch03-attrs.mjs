// CH-03 同一位号在网表与 BOM 里的属性不一致。
// 只比两边都有值的字段——空值不算不一致，那是缺数据，记未判定。
// 值比较走归一化：0.1uF 等于 100nF，10K 等于 10k。
import { indexByDesignator } from '../format/bom.mjs';
import { sameValue, sameCode } from '../util/value.mjs';

export const meta = {
  id: 'CH-03',
  title: '位号属性不一致',
  why: '同一个位号，网表与 BOM 写的封装/值/料号不一样，贴片时会贴错料。',
};

const FIELDS = [
  { key: 'footprint', label: '封装', netlist: (c) => c.footprint, bom: (i) => i.footprint, cmp: sameCode },
  { key: 'value', label: '值', netlist: (c) => c.attrs.Value || c.attrs.Name, bom: (i) => i.value, cmp: sameValue },
  { key: 'mpn', label: '厂商型号', netlist: (c) => c.attrs['Manufacturer Part'], bom: (i) => i.mpn, cmp: sameCode },
  {
    key: 'supplierPart',
    label: '立创料号',
    netlist: (c) => c.attrs['Supplier Part'],
    bom: (i) => i.supplierPart,
    cmp: sameCode,
  },
];

export function run(graph, ctx = {}) {
  const findings = [];
  const push = (severity, subject, reason, evidence, suggestion, fp) =>
    findings.push({ checkId: meta.id, severity, title: meta.title, subject, reason, evidence, suggestion, possibleFalsePositive: fp });

  const bom = ctx.bom;
  if (!bom) {
    return { findings, stats: { evaluated: 0, notEvaluated: graph.components.length, note: '未提供 BOM' } };
  }

  const bomIndex = indexByDesignator(bom);
  let evaluated = 0;
  let notEvaluated = 0;

  for (const comp of graph.components) {
    const item = bomIndex.get(comp.designator);
    if (!item) continue;

    for (const field of FIELDS) {
      const left = field.netlist(comp);
      const right = field.bom(item);
      const verdict = field.cmp(left, right);
      if (verdict === null) {
        notEvaluated += 1;
        continue;
      }
      evaluated += 1;
      if (verdict) continue;

      push(
        'error',
        `${comp.designator} 的${field.label}不一致`,
        `网表写「${left}」，BOM 写「${right}」`,
        [
          { file: graph.file, line: comp.line, text: `${comp.designator} ${field.label}：${left}` },
          { file: bom.file, line: item.line, text: `${comp.designator} ${field.label}：${right}` },
        ],
        `以实物为准统一两处；${field.label}不一致会导致贴错料`,
        '若 BOM 由人工改过而未回写原理图，两边本就会不同——以哪边为准要人判断',
      );
    }
  }

  return { findings, stats: { evaluated, notEvaluated } };
}
