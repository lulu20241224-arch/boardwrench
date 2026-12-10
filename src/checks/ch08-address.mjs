// CH-08 地址与片选冲突。
// I2C：同一总线上的器件如果地址区间没有交集之外的可能，就是硬冲突；
//      同型号多颗可配置地址的，只报 info（需要人确认地址脚接法）。
// SPI：一条 CS 网络上挂了 3 个以上引脚（排除上拉电阻）时报警。
import { readFileSync } from 'node:fs';
import { pinEvidence } from '../util/evidence.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const meta = {
  id: 'CH-08',
  title: '地址与片选冲突',
  why: '两个从机地址相同，或两个从机共用一根片选，总线上的数据会互相踩。',
};

const HERE = dirname(fileURLToPath(import.meta.url));
const TABLE = JSON.parse(readFileSync(join(HERE, '..', '..', 'constraints', 'i2c-addresses.json'), 'utf8'));

const PASSIVE = /^(Res|RES|res_|Cap|CAP|cap_|Ind|IND|LED|D_)/;

function isPassive(comp) {
  if (!comp) return false;
  return PASSIVE.test(comp.parttype || '') || PASSIVE.test(comp.device || '');
}

function parseRange(spec) {
  const m = String(spec).match(/^0x([0-9a-f]+)(?:-0x([0-9a-f]+))?$/i);
  if (!m) return null;
  const lo = parseInt(m[1], 16);
  const hi = m[2] ? parseInt(m[2], 16) : lo;
  return { lo, hi };
}

/** 用 PARTTYPE / Device / Manufacturer Part 去表里找地址 */
export function lookupAddress(comp) {
  if (!comp) return null;
  const candidates = [comp.parttype, comp.device, comp.attrs['Manufacturer Part'], comp.attrs.Name]
    .filter(Boolean)
    .map((s) => String(s).toUpperCase().replace(/\s+/g, ''));

  for (const [name, entry] of Object.entries(TABLE.parts)) {
    const key = name.toUpperCase();
    for (const cand of candidates) {
      // AMS1117 这类带后缀的也算命中：只要型号片段出现即可，但要求至少 4 个字符
      if (cand === key || (key.length >= 4 && cand.startsWith(key))) {
        return { name, ranges: entry.addresses.map(parseRange).filter(Boolean) };
      }
    }
  }
  return null;
}

const isI2cName = (n) => /SDA/i.test(n);
const siblingScl = (n) => n.replace(/SDA/i, 'SCL');
const isCsNet = (n) => /(^|_)(N?SS|CS)\d*$/i.test(n) || /_CS$/i.test(n);

export function run(graph) {
  const findings = [];
  let evaluated = 0;
  let notEvaluated = 0;

  const push = (severity, subject, reason, evidence, suggestion, fp) =>
    findings.push({ checkId: meta.id, severity, title: meta.title, subject, reason, evidence, suggestion, possibleFalsePositive: fp });

  // ---- I2C ----
  for (const net of graph.nets) {
    if (!isI2cName(net.name)) continue;
    const scl = graph.netsByName.get(siblingScl(net.name));
    if (!scl) {
      notEvaluated += 1;
      continue;
    }

    const devices = net.pins
      .map((p) => p.component)
      .filter((c) => c && !isPassive(c))
      // 去重：同一器件多个引脚只算一次
      .filter((c, i, arr) => arr.findIndex((x) => x.designator === c.designator) === i);

    if (devices.length < 2) continue;

    evaluated += 1;
    const resolved = [];
    for (const d of devices) {
      const addr = lookupAddress(d);
      if (!addr || addr.ranges.length === 0) {
        notEvaluated += 1;
        continue;
      }
      resolved.push({ comp: d, addr });
    }

    // 硬冲突：两颗器件都只有一个固定地址且相同
    for (let i = 0; i < resolved.length; i += 1) {
      for (let j = i + 1; j < resolved.length; j += 1) {
        const a = resolved[i];
        const b = resolved[j];
        const fixedA = a.addr.ranges.length === 1 && a.addr.ranges[0].lo === a.addr.ranges[0].hi;
        const fixedB = b.addr.ranges.length === 1 && b.addr.ranges[0].lo === b.addr.ranges[0].hi;
        if (fixedA && fixedB && a.addr.ranges[0].lo === b.addr.ranges[0].lo) {
          push(
            'error',
            `${net.name} 上 ${a.comp.designator} 与 ${b.comp.designator} 地址冲突`,
            `两颗器件的 I2C 地址都是 0x${a.addr.ranges[0].lo.toString(16).toUpperCase()}，且都不可配`,
            [
              { file: graph.file, line: net.line, text: `网络 ${net.name}` },
              { file: graph.file, line: a.comp.line, text: `${a.comp.designator}（${a.addr.name}）` },
              { file: graph.file, line: b.comp.line, text: `${b.comp.designator}（${b.addr.name}）` },
            ],
            '换用地址可配的型号，或把其中一颗挪到另一条 I2C 总线',
          );
        }
      }
    }

    // 同型号多颗、地址可配：只提示需要确认
    const byName = new Map();
    for (const r of resolved) byName.set(r.addr.name, [...(byName.get(r.addr.name) ?? []), r.comp]);
    for (const [name, list] of byName) {
      if (list.length < 2) continue;
      const entry = TABLE.parts[name];
      if (entry && entry.addresses.length === 1 && !entry.addresses[0].includes('-')) continue;
      push(
        'info',
        `${net.name} 上 ${list.length} 颗同型号 ${name}`,
        `同一条 I2C 总线上有 ${list.length} 颗 ${name}（${list.map((c) => c.designator).join('、')}），地址可配，需要确认地址脚接法各不相同`,
        [{ file: graph.file, line: net.line, text: `网络 ${net.name}` }],
        '确认每颗的地址配置引脚接到了不同电平',
        '地址由引脚电平决定，网表看不出电平时会误报',
      );
    }
  }

  // ---- SPI 片选 ----
  for (const net of graph.nets) {
    if (!isCsNet(net.name)) continue;
    const devices = net.pins
      .map((p) => p.component)
      .filter((c) => c && !isPassive(c))
      .filter((c, i, arr) => arr.findIndex((x) => x.designator === c.designator) === i);
    evaluated += 1;
    if (devices.length > 2) {
      push(
        'warn',
        `片选 ${net.name} 上挂了 ${devices.length} 个器件`,
        `${devices.map((c) => c.designator).join('、')} 共用一条片选，同一时刻只能选中一个，其余会被同时拉低`,
        [
          { file: graph.file, line: net.line, text: `网络 ${net.name}` },
          ...net.pins.slice(0, 3).map((p) => pinEvidence(graph, p, p.raw)),
        ],
        '给每个从机独立的片选，或确认这里确实用的是菊花链',
        '若网络名里带 CS 但不是片选（例如 CS 是电流采样），会误报',
      );
    }
  }

  return { findings, stats: { evaluated, notEvaluated } };
}
