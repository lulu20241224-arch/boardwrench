// CH-06 电源树断链：电源轨有负载但没有源。
// 判据靠引脚名与器件属性，不猜。宁可漏报。
import { isRailName, voltageOf } from '../util/voltage.mjs';
import { pinEvidence } from '../util/evidence.mjs';

export const meta = {
  id: 'CH-06',
  title: '电源树断链',
  why: '一条电源轨上有负载，却找不到给它供电的引脚，上电就是全不亮。',
};

// 引脚名里出现这些，视为电源输出端
const SOURCE_PIN = /^(VOUT|VO|OUT|VBUS|VUSB|VCC_OUT|SW|LX|SOURCE|DRAIN|VDD_OUT|VOUT\d)$/i;

function isSourcePin(pin) {
  if (pin.symbolPin && SOURCE_PIN.test(pin.symbolPin)) return true;
  // 器件本身标了输出电压，说明它是个电源器件
  if (pin.component && pin.component.attrs['Output Voltage']) return true;
  return false;
}

export function run(graph) {
  const findings = [];
  let evaluated = 0;
  let notEvaluated = 0;

  // 判断"谁在供电"要靠引脚功能名（VOUT/VBUS/SW）。v2 工程的符号引脚只有编号没有名字，
  // 这种情况下任何结论都会是误报，直接记未判定。
  const pins = graph.nets.flatMap((n) => n.pins);
  const named = pins.filter((p) => p.symbolPin && p.symbolPin.trim()).length;
  if (pins.length > 0 && named / pins.length < 0.2) {
    return {
      findings,
      stats: { evaluated: 0, notEvaluated: graph.nets.filter((n) => isRailName(n.name)).length, note: '引脚没有功能名，无法判断供电源' },
    };
  }

  const push = (severity, subject, reason, evidence, suggestion, fp) =>
    findings.push({ checkId: meta.id, severity, title: meta.title, subject, reason, evidence, suggestion, possibleFalsePositive: fp });

  for (const net of graph.nets) {
    if (!isRailName(net.name)) continue;
    if (net.pins.length === 0) continue;

    evaluated += 1;
    const hasSource = net.pins.some(isSourcePin);
    if (hasSource) continue;

    const loads = net.pins
      .filter((p) => p.component && p.component.attrs['Output Voltage'] === undefined)
      .slice(0, 5)
      .map((p) => `${p.ref}-${p.pin}`);

    if (loads.length === 0) {
      notEvaluated += 1;
      continue;
    }

    push(
      'warn',
      `电源轨 ${net.name} 找不到供电端`,
      `该电源轨上有 ${net.pins.length} 个引脚，但没有一个引脚名属于电源输出（VOUT/OUT/VBUS/SW），也没有器件标了输出能力`,
      [
        { file: graph.file, line: net.line, text: `网络 ${net.name}（${voltageOf(net.name) ?? '?'}V）` },
        ...net.pins.slice(0, 3).map((p) => pinEvidence(graph, p, p.raw)),
      ],
      `确认 ${loads.join('、')} 的供电从哪里来；若由另一张图页供电，可以在本页加一个跨页端口`,
      '跨页供电、或用连接器引脚名与 VOUT 无关时，会误报。看引脚名是否真的没有源',
    );
  }

  return { findings, stats: { evaluated, notEvaluated } };
}
