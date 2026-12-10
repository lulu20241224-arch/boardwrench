// CH-09 上拉/下拉缺失或越界。
// 只判 I2C 总线（SDA/SCL）：漏上拉是硬故障，误报面也最小。
// 其他类型的网络（复位、BOOT、片选）需要器件手册才知道要求，本轮不做。
import { isRailName } from '../util/voltage.mjs';
import { parseValue } from '../util/value.mjs';
import { pinEvidence } from '../util/evidence.mjs';

export const meta = {
  id: 'CH-09',
  title: 'I2C 上拉缺失或越界',
  why: 'I2C 是开漏总线，没有上拉电阻就永远拉不高，总线读不到任何数据。',
};

const PASSIVE_RES = /^(Res|RES|res_)/;
const PULL_MIN = 1000;
const PULL_MAX = 20000;

function isResistor(comp) {
  if (!comp) return false;
  return PASSIVE_RES.test(comp.parttype || '') || PASSIVE_RES.test(comp.device || '');
}

/**
 * 找出挂在这条网络上的上拉电阻：电阻的另一个引脚在电源轨上。
 * @returns {{designator:string, comp:object, value:string, ohms:number|null, railNet:string, line:number}[]}
 */
function findPullups(graph, net) {
  const out = [];
  const seen = new Set();
  for (const pin of net.pins) {
    const comp = pin.component;
    if (!comp || !isResistor(comp) || seen.has(comp.designator)) continue;
    seen.add(comp.designator);

    // 该电阻的其它引脚落在哪条网络上
    let railNet = null;
    let railLine = null;
    for (const other of graph.nets) {
      if (other === net) continue;
      const hit = other.pins.find((p) => p.component && p.component.designator === comp.designator && p.pin !== pin.pin);
      if (hit) {
        if (isRailName(other.name)) {
          railNet = other.name;
          railLine = hit.line;
          break;
        }
      }
    }

    if (!railNet) continue;
    const value = comp.attrs.Value || comp.attrs.Name || '';
    const parsed = parseValue(value);
    out.push({ designator: comp.designator, comp, value, ohms: parsed && parsed.kind === 'resistance' ? parsed.value : null, railNet, line: railLine });
  }
  return out;
}

export function run(graph) {
  const findings = [];
  let evaluated = 0;
  let notEvaluated = 0;

  const push = (severity, subject, reason, evidence, suggestion, fp) =>
    findings.push({ checkId: meta.id, severity, title: meta.title, subject, reason, evidence, suggestion, possibleFalsePositive: fp });

  for (const net of graph.nets) {
    if (!/SDA|SCL/i.test(net.name)) continue;

    const devices = net.pins
      .map((p) => p.component)
      .filter((c) => c && !isResistor(c) && !/^(Cap|CAP)/.test(c.parttype || ''))
      .filter((c, i, arr) => arr.findIndex((x) => x.designator === c.designator) === i);

    // 只有 1 个器件说明这不是一条完整的总线，交给 CH-11 处理
    if (devices.length < 2) continue;

    evaluated += 1;
    const pulls = findPullups(graph, net);

    if (pulls.length === 0) {
      push(
        'error',
        `${net.name} 没有上拉电阻`,
        `该总线上有 ${devices.length} 个器件（${devices.map((d) => d.designator).join('、')}），但没有任何电阻把这条线接到电源轨`,
        [
          { file: graph.file, line: net.line, text: `网络 ${net.name}` },
          ...net.pins.slice(0, 3).map((p) => pinEvidence(graph, p, p.raw)),
        ],
        '在 SDA 与 SCL 上各加一个 2.2k–10k 上拉到该总线的电源轨',
        '若某一颗芯片或模组内部已经带上拉，外部可以不加——看器件手册',
      );
      continue;
    }

    for (const pull of pulls) {
      if (pull.ohms === null) {
        notEvaluated += 1;
        continue;
      }
      if (pull.ohms < PULL_MIN || pull.ohms > PULL_MAX) {
        push(
          'warn',
          `${net.name} 的上拉阻值 ${pull.value} 越界`,
          `${pull.designator} = ${pull.value}，接到 ${pull.railNet}。I2C 常用区间是 ${PULL_MIN}–${PULL_MAX} 欧，过小会超灌电流，过大上升沿变慢`,
          [
            { file: graph.file, line: net.line, text: `网络 ${net.name}` },
            { file: graph.file, line: pull.comp.line, text: `${pull.designator} = ${pull.value} → ${pull.railNet}` },
          ],
          `改成 2.2k–4.7k；高速或长线用更小的值`,
          '总线电容很小的短线上，更小的上拉也能工作；以手册的上升时间要求为准',
        );
      }
    }
  }

  return { findings, stats: { evaluated, notEvaluated } };
}
