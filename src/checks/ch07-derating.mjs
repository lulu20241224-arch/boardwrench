// CH-07 耐压降额：电源轨电压 × 1.5 不得超过器件的绝对最大输入。
// 参数来自网表自带的立创属性（Maximum Input Voltage / Vceo），零成本、零 AI。
// 只认"绝对最大"类字段，不碰 Supply Voltage 这类推荐工作范围——那是 CH-07 最容易误报的来源。
import { isRailName, voltageOf, parseVolts } from '../util/voltage.mjs';
import { attrEvidence, pinEvidence } from '../util/evidence.mjs';

export const meta = {
  id: 'CH-07',
  title: '耐压降额不足',
  why: '这条网络上的电压乘 1.5 已经超过器件的绝对最大值，长期工作会击穿。',
};

// 字段与"该字段管哪些引脚"绑定。这是本检查最容易出错的地方：
// `Maximum Input Voltage` 管的是输入脚（VIN/IN），套到 VOUT 上就会误报。
// 故意不含 `Supply Voltage`（推荐工作范围），取了会大量误报。
const RATING_RULES = [
  {
    field: 'Maximum Input Voltage',
    pins: /^(VIN|VIN\d|IN|IN\d|VI|PVIN|AVIN|VCC|VDD|V\+)$/i,
  },
  {
    field: 'Absolute Maximum Input Voltage',
    pins: /^(VIN|VIN\d|IN|IN\d|VI|PVIN|AVIN|VCC|VDD|V\+)$/i,
  },
  {
    field: 'Collector-Emitter Breakdown Voltage (Vceo)',
    pins: /^C$/i,
  },
  {
    field: 'Maximum Voltage',
    pins: /.*/,
  },
  {
    field: 'Voltage - Rated',
    pins: /.*/,
  },
];

const DERATING = 1.5;

/**
 * 找适用于这个引脚的最高额定值。
 * 字段存在但不适用于该引脚时返回 null（记未判定，不猜）。
 */
function ratingFor(comp, pinName) {
  const name = String(pinName ?? '').trim();
  for (const rule of RATING_RULES) {
    if (!rule.pins.test(name)) continue;
    const raw = comp.attrs[rule.field];
    if (!raw) continue;
    const v = parseVolts(raw);
    if (v !== null) {
      return {
        field: rule.field,
        value: v,
        raw,
        file: comp.attrFiles?.[rule.field] ?? null,
        line: comp.attrLines?.[rule.field] ?? null,
      };
    }
  }
  return null;
}

export function run(graph) {
  const findings = [];
  let evaluated = 0;
  let notEvaluated = 0;
  const seen = new Set();

  const push = (severity, subject, reason, evidence, suggestion, fp) =>
    findings.push({ checkId: meta.id, severity, title: meta.title, subject, reason, evidence, suggestion, possibleFalsePositive: fp });

  for (const net of graph.nets) {
    if (!isRailName(net.name)) continue;
    const rail = voltageOf(net.name);
    if (rail === null) {
      // 名字像电源轨但推不出电压：计未判定，不要静默跳过。
      notEvaluated += 1;
      continue;
    }

    for (const pin of net.pins) {
      const comp = pin.component;
      if (!comp) continue;
      const key = `${net.name}\u0000${comp.designator}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const rating = ratingFor(comp, pin.symbolPin);
      if (!rating) {
        notEvaluated += 1;
        continue;
      }
      evaluated += 1;

      const required = rail * DERATING;
      if (required > rating.value) {
        // 参数来源可能来自器件库（DEVICE 文档）而不是图页，所以证据要带自己的文件和行号；
        // 两边都没有行号时退到器件所在行，绝不让报告出现 `file:undefined`。
        const ratingEvidence = rating.line
          ? { file: rating.file ?? graph.file, line: rating.line, text: `${rating.field}: ${rating.raw}` }
          : attrEvidence(graph, comp, rating.field, `${comp.designator} ${rating.field}: ${rating.raw}`);
        push(
          'error',
          `${comp.designator} 在 ${net.name} 上耐压不足`,
          `${net.name} 按 ${rail}V 计，降额 ${DERATING}× 需要 ≥${required.toFixed(2)}V；器件 ${rating.field} 只有 ${rating.raw}`,
          [
            { file: graph.file, line: net.line, text: `网络 ${net.name}（${rail}V）` },
            pinEvidence(graph, pin, pin.raw),
            ratingEvidence,
          ],
          `换用耐压 ≥${Math.ceil(required)}V 的同类器件，或降低该轨电压`,
          '若实际工作电压远低于网络名所示的标称值（例如经分压后），会误报；看该网络实际加在器件上的电压',
        );
      }
    }
  }

  return { findings, stats: { evaluated, notEvaluated } };
}
