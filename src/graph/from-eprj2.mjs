// 从 .eprj2（v2 JSON 行格式）建图。与 from-eprj3 输出同一套图模型，检查项直接复用。
//
// v2 与 v3 的区别：
//   · 没有 DOCHEAD / ticket 合并，一个文档就是一段 JSONL
//   · 引脚几何在工程库的 SYMBOL 条目里（components 表 docType=2）
//   · 引脚只有编号，没有 VIN/VOUT 这种功能名 —— 所以依赖引脚名的检查会退化为未判定
import { DOC_TYPES } from '../format/eprj2.mjs';

// v2 的坐标落在 0.1 的细网格上，引脚算出来的坐标会带小数残差（629.52771 对 629.5）。
// 按 0.5 吸附后，引脚与导线端点的匹配率从 47% 升到 95%。
const SNAP = 0.5;
const key = (x, y) => `${Math.round(Number(x) / SNAP) * SNAP},${Math.round(Number(y) / SNAP) * SNAP}`;

class UnionFind {
  constructor() {
    this.parent = new Map();
  }
  add(id) {
    if (!this.parent.has(id)) this.parent.set(id, id);
  }
  find(id) {
    this.add(id);
    let root = id;
    while (this.parent.get(root) !== root) root = this.parent.get(root);
    let cur = id;
    while (this.parent.get(cur) !== root) {
      const next = this.parent.get(cur);
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }
  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

/**
 * 组件坐标变换：先镜像、再旋转、最后平移。
 * v2 的 rotation 是**逆时针**为正（与 v3 相反），实测依据：逆时针 95% 引脚落在导线端点上，
 * 顺时针只有 41%。
 */
export function transformPinV2(px, py, comp, sign = 1) {
  const x = comp.mirror ? -px : px;
  const y = py;
  const rad = (sign * (comp.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: comp.x + x * cos - y * sin, y: comp.y + x * sin + y * cos };
}

/** 一个符号条目里的引脚 */
export function symbolPins(symbol) {
  const out = [];
  const pinName = new Map();
  for (const r of symbol.rows) {
    if (r.type === 'ATTR' && r.raw[3] === 'NAME') pinName.set(r.raw[2], r.raw[4]);
  }
  for (const r of symbol.rows) {
    if (r.type !== 'PIN') continue;
    const a = r.raw;
    out.push({
      id: a[1],
      number: String(pinName.get(a[1]) ?? a[2] ?? ''),
      name: '', // v2 符号通常没有功能引脚名
      x: a[4],
      y: a[5],
      rotation: a[7],
    });
  }
  return out;
}

/**
 * @param {object} project readEprj2 的返回值
 * @param {object} page 其中一个 pages[]
 */
export function buildPageGraphV2(project, page, { rotationSign = 1 } = {}) {
  const comps = [];
  const attrs = [];
  const wires = [];
  for (const r of page.rows) {
    if (r.type === 'COMPONENT') comps.push({ id: r.raw[1], x: r.raw[3], y: r.raw[4], rotation: r.raw[5] ?? 0, mirror: r.raw[6] === 1, line: r.line });
    else if (r.type === 'ATTR') attrs.push({ id: r.raw[1], parent: r.raw[2], key: r.raw[3], value: r.raw[4], line: r.line });
    else if (r.type === 'WIRE') wires.push({ id: r.raw[1], points: r.raw[2] ?? [], line: r.line });
  }

  // v2 没有独立文件：一个文档就是一段解码后的 JSONL。
  // 证据里的「行号」指这段文本的行号，file 写成「文件#文档 uuid」，方便人回去查。
  const graphFile = `${project.path}#${page.uuid}`;

  const attrsOf = new Map();
  const attrSrcOf = new Map();
  for (const a of attrs) {
    if (!a.parent) continue;
    if (!attrsOf.has(a.parent)) attrsOf.set(a.parent, {});
    attrsOf.get(a.parent)[a.key] = a.value;
    if (!attrSrcOf.has(a.parent)) attrSrcOf.set(a.parent, {});
    attrSrcOf.get(a.parent)[a.key] = { file: graphFile, line: a.line };
  }

  const components = [];
  const pins = [];
  const flags = [];

  for (const c of comps) {
    const a = attrsOf.get(c.id) ?? {};
    const device = a.Device ? project.devices.get(a.Device) : null;
    const devAttrs = device?.attrs ?? {};
    const symbolUuid = a.Symbol || devAttrs.Symbol;
    const symbol = symbolUuid ? project.symbols.get(symbolUuid) : null;
    const designator = a.Designator || devAttrs.Designator || '';
    const footprint = a.Footprint
      ? project.footprints.get(a.Footprint)?.title || ''
      : devAttrs.Footprint
        ? project.footprints.get(devAttrs.Footprint)?.title || ''
        : '';

    const parttype = device?.title || devAttrs.Name || a.Name || '';
    const merged = { ...devAttrs, ...a };
    if (parttype) merged.Name = parttype;
    // 属性来源：图页 ATTR 行的行号（DEVICE 库里的属性在 SQLite 表里，没有文本行号）
    const attrLines = {};
    const attrFiles = {};
    for (const [key, src] of Object.entries(attrSrcOf.get(c.id) ?? {})) {
      attrLines[key] = src.line;
      attrFiles[key] = src.file;
    }

    // 没有位号的当作电源符号 / 图框，只用来给网络起名
    if (!designator) {
      const title = symbol?.title ?? '';
      const m = title.match(/^(?:Ground[-_]?)?(GND|AGND|DGND|VCC|VDD|VSS|VBUS|\+?\d+V\d*)$/i);
      if (m) flags.push({ comp: c, symbol, name: m[1].toUpperCase() });
      continue;
    }

    const comp = {
      designator,
      parttype,
      footprint,
      device: a.Device || '',
      inBom: String(merged['Add into BOM'] ?? 'yes').toLowerCase() !== 'no',
      toPcb: true,
      attrs: merged,
      attrLines,
      attrFiles,
      line: c.line ?? 0,
      nets: [],
      x: c.x,
      y: c.y,
      rotation: c.rotation,
      isMirror: c.mirror,
    };
    components.push(comp);

    if (!symbol) continue;
    for (const p of symbolPins(symbol)) {
      const abs = transformPinV2(p.x, p.y, comp, rotationSign);
      pins.push({
        ref: designator,
        pin: p.number,
        symbolPin: p.name,
        type: '',
        x: abs.x,
        y: abs.y,
        line: c.line ?? 0,
        component: comp,
      });
    }
  }

  // 导线
  const segments = [];
  const wireNames = new Map();
  for (const a of attrs) {
    if (a.key === 'NET' && a.parent && a.value) wireNames.set(a.parent, { name: String(a.value), line: a.line });
  }
  for (const w of wires) {
    for (const seg of w.points) {
      if (!Array.isArray(seg) || seg.length < 4) continue;
      segments.push({ group: w.id, x1: seg[0], y1: seg[1], x2: seg[2], y2: seg[3], line: w.line });
    }
  }

  const uf = new UnionFind();
  for (const s of segments) uf.union(key(s.x1, s.y1), key(s.x2, s.y2));
  for (const p of pins) uf.add(key(p.x, p.y));

  // 覆盖率：有多少引脚真的落在导线端点上。太低说明几何没还原对，此时不能给结论。
  const wirePoints = new Set();
  for (const s of segments) {
    wirePoints.add(key(s.x1, s.y1));
    wirePoints.add(key(s.x2, s.y2));
  }
  let pinned = 0;
  for (const p of pins) if (wirePoints.has(key(p.x, p.y))) pinned += 1;
  const pinCoverage = pins.length === 0 ? 0 : pinned / pins.length;

  const namesByRoot = new Map();
  const lineByNameRoot = new Map();
  const addName = (node, name, line) => {
    if (!node || !name) return;
    const root = uf.find(node);
    if (!namesByRoot.has(root)) namesByRoot.set(root, new Set());
    namesByRoot.get(root).add(name);
    if (line && !lineByNameRoot.has(root)) lineByNameRoot.set(root, line);
  };

  for (const s of segments) {
    const hit = wireNames.get(s.group);
    if (!hit) continue;
    addName(key(s.x1, s.y1), hit.name, hit.line);
  }
  for (const f of flags) {
    for (const p of symbolPins(f.symbol ?? { rows: [] })) {
      const abs = transformPinV2(p.x, p.y, f.comp, rotationSign);
      addName(key(abs.x, abs.y), f.name, 0);
    }
  }

  const rawNets = [];
  const byRoot = new Map();
  for (const p of pins) {
    const root = uf.find(key(p.x, p.y));
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root).push(p);
  }
  for (const [root, list] of byRoot) {
    const names = [...(namesByRoot.get(root) ?? [])].sort();
    rawNets.push({
      name: names[0] ?? '',
      line: lineByNameRoot.get(root) ?? list[0].line,
      pins: list.map((p) => ({ raw: `${p.ref}-${p.pin}`, line: p.line, ref: p.ref, pin: p.pin, symbolPin: p.symbolPin, type: p.type, component: p.component })),
    });
  }

  const nets = [];
  const named = new Map();
  for (const n of rawNets) {
    if (!n.name) {
      nets.push(n);
      continue;
    }
    const prev = named.get(n.name);
    if (!prev) {
      const copy = { name: n.name, line: n.line, pins: [...n.pins] };
      named.set(n.name, copy);
      nets.push(copy);
    } else {
      const seen = new Set(prev.pins.map((p) => `${p.ref}\u0000${p.pin}`));
      for (const p of n.pins) {
        const k = `${p.ref}\u0000${p.pin}`;
        if (seen.has(k)) continue;
        seen.add(k);
        prev.pins.push(p);
      }
    }
  }
  const finalNets = nets.filter((n) => n.name || n.pins.length >= 2);
  for (const n of finalNets) for (const p of n.pins) p.component.nets.push(n.name);

  const byDesignator = new Map();
  for (const c of components) {
    if (!byDesignator.has(c.designator)) byDesignator.set(c.designator, []);
    byDesignator.get(c.designator).push(c);
  }

  return {
    file: graphFile,
    pageTitle: page.title,
    pageUuid: page.uuid,
    schematicUuid: null,
    components,
    nets: finalNets,
    byDesignator,
    netsByName: new Map(finalNets.filter((n) => n.name).map((n) => [n.name, n])),
    strayWireGroups: 0,
    pinCoverage,
    problems: page.problems ?? [],
    getComponent(ref) {
      const list = byDesignator.get(ref);
      return list && list.length === 1 ? list[0] : null;
    },
  };
}

export function buildGraphsFromEprj2(project) {
  return project.pages.map((page) => buildPageGraphV2(project, page));
}

export { DOC_TYPES };
