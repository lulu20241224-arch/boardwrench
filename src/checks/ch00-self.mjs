// CH-00 网表自洽：这一条给其他检查兜底。
// 数据本身有问题时，任何结论都不可信，所以先报数据问题。
export const meta = {
  id: 'CH-00',
  title: '网表自洽',
  why: '解析器与导出数据的一致性。这一条报错时，其他检查的结论要打折看。',
};

export function run(graph) {
  const findings = [];
  let evaluated = 0;

  const push = (severity, subject, reason, evidence, suggestion, fp) =>
    findings.push({
      checkId: meta.id,
      severity,
      title: meta.title,
      subject,
      reason,
      evidence,
      suggestion,
      possibleFalsePositive: fp,
    });

  // 1. 解析阶段发现的结构问题
  for (const p of graph.problems) {
    push('error', p.code, p.message, [{ file: graph.file, line: p.line, text: p.message }], '检查导出是否完整');
  }

  // 2. 位号重复
  const seen = new Map();
  for (const c of graph.components) {
    if (!c.designator) continue;
    evaluated += 1;
    if (seen.has(c.designator)) {
      push(
        'error',
        `位号重复 ${c.designator}`,
        `位号 ${c.designator} 在网表里出现多次，网络归属无法唯一确定`,
        [
          { file: graph.file, line: seen.get(c.designator).line, text: c.designator },
          { file: graph.file, line: c.line, text: c.designator },
        ],
        '重新导出网表；若仍重复，说明原理图里真有同位号器件',
      );
    } else {
      seen.set(c.designator, c);
    }
  }

  // 3. 网络引用了不存在的位号
  for (const net of graph.nets) {
    for (const pin of net.pins) {
      evaluated += 1;
      if (!pin.ref) {
        push(
          'error',
          `网络 ${net.name} 有无法解析的引脚行`,
          '引脚行不符合 `位号-引脚 符号-引脚名 类型` 的格式',
          [{ file: graph.file, line: pin.line, text: pin.raw }],
          '检查导出格式；若符号名里含空格，需要改解析规则',
        );
        continue;
      }
      if (!graph.getComponent(pin.ref)) {
        push(
          'error',
          `网络 ${net.name} 引用了不存在的位号 ${pin.ref}`,
          '网络块里的引脚指向了器件块中不存在的位号',
          [{ file: graph.file, line: pin.line, text: pin.raw }],
          '重新导出；若持续存在，说明网表已损坏',
        );
      }
      if (!pin.pin) {
        push(
          'warn',
          `网络 ${net.name} 的引脚号为空`,
          `引脚行中位号 ${pin.ref} 后面没有引脚号`,
          [{ file: graph.file, line: pin.line, text: pin.raw }],
          '检查符号定义里的引脚编号是否缺失',
        );
      }
    }
  }

  // 4. 进 BOM 却没有型号
  for (const c of graph.components) {
    if (!c.inBom) continue;
    evaluated += 1;
    if (!c.parttype) {
      push(
        'warn',
        `器件 ${c.designator} 进 BOM 但缺少 PARTTYPE`,
        'BOM 里有这一项，但拿不到器件型号，采购和比对都会出问题',
        [{ file: graph.file, line: c.line, text: c.designator }],
        '在原理图里给该器件指定器件（Device）',
      );
    }
  }

  return { findings, stats: { evaluated, notEvaluated: 0 } };
}
