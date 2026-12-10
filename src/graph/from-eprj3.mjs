// 从 .eprj3 直接建图：不经过客户端，不需要导出网表。
//
// 器件来自 SCH_PAGE 的 COMPONENT 记录（属性在 ATTR 里），
// 引脚几何来自 SYMBOL 文档，连接关系靠导线端点与引脚坐标做并查集。
// 网络名来自导线组上的 NET 属性，以及电源符号的 Global Net Name。

// 坐标归一化到 0.001。用 toFixed 而不是 round(倍数)*倍数——
// 后者会把 725 变成 725.0000000000001，导致引脚与导线端点对不上。
const key = (x, y) => `${Number(x).toFixed(3)},${Number(y).toFixed(3)}`;

/**
 * 组件坐标变换：先镜像、再旋转、最后平移。
 *
 * ⚠️ rotation 在 .eprj3 本地文件里是**顺时针**为正，与官方文档写的"逆时针为正"相反。
 * 实测依据：按顺时针算，46 个已知引脚全部落到客户端网表所说的网络上；
 * 按逆时针算只有 34 个对得上。见 docs/verification.md。
 */
export function transformPin(px, py, comp) {
  const x = comp.isMirror ? -px : px;
  const y = py;
  const rad = (-(comp.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: comp.x + x * cos - y * sin,
    y: comp.y + x * sin + y * cos,
  };
}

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
    // 路径压缩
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

/** 点是否落在线段上（含端点） */
function onSegment(px, py, x1, y1, x2, y2) {
  const cross = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
  if (Math.abs(cross) > 1e-6) return false;
  const dot = (px - x1) * (x2 - x1) + (py - y1) * (y2 - y1);
  if (dot < -1e-6) return false;
  const len2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
  return dot <= len2 + 1e-6;
}

/**
 * 把工程里的一页原理图建成检查用的图。
 * @param {ReturnType<import('../format/eprj3.mjs').readProject>} project
 * @param {object} pageDoc
 */
export function buildPageGraph(project, pageDoc) {
  const attrsOf = project.attrsByParent(pageDoc);
  const attrSources = project.attrSourcesByParent(pageDoc);
  const relativePath = project.relPathOf(pageDoc.file);
  const problems = [];

  // 同一份原理图的名字。两页都叫 P1 的工程靠它区分：`programmer v1 / P1`。
  const schematicName = (() => {
    const schUuid = project.metaOf(pageDoc)?.schematic ?? null;
    if (!schUuid) return '';
    const sch = project.byType('SCH').find((d) => d.uuid === schUuid);
    return sch ? project.metaOf(sch)?.title ?? '' : '';
  })();

  const symbols = new Map();
  for (const doc of project.byType('SYMBOL')) symbols.set(doc.uuid, doc);
  const devices = new Map();
  for (const doc of project.byType('DEVICE')) devices.set(doc.uuid, doc);
  // 封装在工程里是 uuid，网表导出时才换成名字。比对 BOM 需要名字。
  const footprints = new Map();
  for (const doc of project.byType('FOOTPRINT')) {
    footprints.set(doc.uuid, project.metaOf(doc)?.title ?? '');
  }

  /** 取符号的引脚定义 */
  const symbolCache = new Map();
  const symbolInfo = (uuid) => {
    if (!uuid) return null;
    if (symbolCache.has(uuid)) return symbolCache.get(uuid);
    const doc = symbols.get(uuid);
    if (!doc) {
      symbolCache.set(uuid, null);
      return null;
    }
    const pinAttrs = project.attrsByParent(doc);
    const pins = [];
    let globalNetName = null;
    let partId = null;
    // 引脚记录的来源（符号库文件 + 行号）。报告里的证据必须指回真正写着这个引脚的那一行，
    // 不能拿符号文件的行号去标图页文件，否则点开是另一条记录。
    const symbolFile = project.relPathOf(doc.file);
    for (const rec of doc.records.values()) {
      if (rec.type === 'PIN' && rec.data) {
        const a = pinAttrs.get(rec.id) ?? {};
        pins.push({
          id: rec.id,
          number: a['Pin Number'] ?? '',
          name: a['Pin Name'] ?? '',
          type: a['Pin Type'] ?? '',
          x: rec.data.x,
          y: rec.data.y,
          line: rec.line,
          file: symbolFile,
        });
      } else if (rec.type === 'PART' && rec.data) {
        partId = rec.id;
        const a = pinAttrs.get(rec.id) ?? {};
        if (a['Global Net Name']) globalNetName = a['Global Net Name'];
      }
    }
    const info = { uuid, pins, globalNetName, partId, file: symbolFile, title: project.metaOf(doc)?.title ?? '' };
    symbolCache.set(uuid, info);
    return info;
  };

  // ---- 器件 ----
  const components = [];
  const pins = []; // { compId, comp, ref, pin, symbolPin, type, x, y }
  const flags = []; // 电源符号：给网络起名用

  for (const rec of pageDoc.records.values()) {
    if (rec.type !== 'COMPONENT' || !rec.data) continue;
    const compAttrs = attrsOf.get(rec.id) ?? {};
    const deviceDoc = compAttrs.Device ? devices.get(compAttrs.Device) : null;
    const devMeta = deviceDoc ? project.metaOf(deviceDoc) : null;
    const devAttrs = (devMeta && devMeta.attributes) || {};
    // DEVICE 文档的属性写在 META.attributes 里，不在单独的 ATTR 记录里；
    // 证据指向那份器件库文档的 META 行。
    const devMetaRec = deviceDoc ? project.metaRecordOf(deviceDoc) : null;
    const devAttrSources = {};
    if (devMetaRec) {
      for (const key of Object.keys(devAttrs)) devAttrSources[key] = { file: devMetaRec.file, line: devMetaRec.line };
    }
    const symbolUuid = compAttrs.Symbol || devAttrs.Symbol;
    const sym = symbolInfo(symbolUuid);

    const merged = { ...devAttrs, ...compAttrs };
    // 导出网表的 Name/Value 对 IC 取 Manufacturer Part（例：AMS1117-3.3V），
    // 直读时属性里没有 Value，不回填会让 CH-03 对这些器件永远「未判定」。
    if (!merged.Value) merged.Value = merged['Manufacturer Part'] ?? '';
    // 属性来源：器件自身的 ATTR 优先，其次器件库（DEVICE）的定义。
    const attrFiles = {};
    const attrLines = {};
    for (const [key, src] of Object.entries(devAttrSources)) {
      attrFiles[key] = src.file;
      attrLines[key] = src.line;
    }
    for (const [key, src] of Object.entries(attrSources.get(rec.id) ?? {})) {
      attrFiles[key] = src.file;
      attrLines[key] = src.line;
    }
    const designator = compAttrs.Designator || '';
    const parttype = (devMeta && devMeta.title) || (rec.data.partId ? String(rec.data.partId).replace(/\.\d+$/, '') : '');

    // 没有位号的都是电源符号或图框，不当作器件，只用来给网络起名
    if (!designator) {
      if (sym && sym.globalNetName) flags.push({ comp: rec.data, sym, line: rec.line });
      continue;
    }
    if (!sym) {
      problems.push({
        code: 'SYMBOL_MISSING',
        message: `器件 ${designator} 找不到符号文档，引脚连接无法还原`,
        line: rec.line,
      });
    }

    const comp = {
      designator,
      parttype,
      // 属性里的 Footprint 是封装文档的 uuid，这里换成封装名；换不到就留空（记为未判定）
      footprint: footprints.get(merged.Footprint) || '',
      device: compAttrs.Device || '',
      inBom: String(merged['Add into BOM'] ?? '').toLowerCase() === 'yes',
      toPcb: String(merged['Convert to PCB'] ?? '').toLowerCase() === 'yes',
      attrs: merged,
      attrLines,
      attrFiles,
      line: rec.line,
      nets: [],
      x: rec.data.x,
      y: rec.data.y,
      rotation: rec.data.rotation ?? 0,
      isMirror: !!rec.data.isMirror,
    };
    components.push(comp);

    if (!sym) continue;
    for (const p of sym.pins) {
      const abs = transformPin(p.x, p.y, comp);
      pins.push({
        compId: rec.id,
        comp,
        ref: designator,
        pin: p.number,
        symbolPin: p.name,
        type: p.type,
        x: abs.x,
        y: abs.y,
        // 图页里的器件行（落点）+ 符号库里真正的引脚行（证据）
        line: rec.line,
        srcFile: p.file,
        srcLine: p.line,
      });
    }
  }

  // ---- 导线 ----
  const wireNames = new Map(); // wireGroup → { name, line }
  for (const rec of pageDoc.records.values()) {
    if (rec.type !== 'ATTR' || !rec.data) continue;
    if (rec.data.key === 'NET' && rec.data.parentId && rec.data.value) {
      wireNames.set(rec.data.parentId, { name: rec.data.value, line: rec.line });
    }
  }

  // 有效的导线组：WIRE 记录还在（被删除的组只剩 LINE，那些线不算）
  const liveWireGroups = new Set();
  for (const rec of pageDoc.records.values()) {
    if (rec.type === 'WIRE' && rec.data) liveWireGroups.add(rec.id);
  }

  const segments = []; // { group, x1, y1, x2, y2 }
  const wireGroups = new Map(); // group → segments[]
  for (const rec of pageDoc.records.values()) {
    if (rec.type !== 'LINE' || !rec.data) continue;
    const d = rec.data;
    if (!d.lineGroup) continue; // 只是图形线，不参与连接
    if (liveWireGroups.size > 0 && !liveWireGroups.has(d.lineGroup)) continue; // 组已被删除
    const seg = { group: d.lineGroup, x1: d.startX, y1: d.startY, x2: d.endX, y2: d.endY, line: rec.line };
    segments.push(seg);
    if (!wireGroups.has(d.lineGroup)) wireGroups.set(d.lineGroup, []);
    wireGroups.get(d.lineGroup).push(seg);
  }

  // ---- 并查集：导线端点 + 引脚坐标 ----
  const uf = new UnionFind();
  for (const s of segments) {
    uf.union(key(s.x1, s.y1), key(s.x2, s.y2));
  }
  // 只在端点相连：客户端（和编辑器）在引脚处会把导线打断，
  // 所以"引脚恰好落在某段导线的中间"不算连接。实测反例：v1 页的 CN2 排针
  // 只是被别的导线穿过，客户端认为它完全未连接，我们如果连通就会误判。
  for (const p of pins) uf.add(key(p.x, p.y));

  // ---- 网络命名 ----
  const namesByRoot = new Map(); // root → Set<name>
  const lineByNameRoot = new Map(); // root → 起名记录的行号
  const addName = (node, name, line) => {
    if (!node || !name) return;
    const root = uf.find(node);
    if (!namesByRoot.has(root)) namesByRoot.set(root, new Set());
    namesByRoot.get(root).add(name);
    if (line && !lineByNameRoot.has(root)) lineByNameRoot.set(root, line);
  };
  for (const [group, segs] of wireGroups) {
    const hit = wireNames.get(group);
    if (!hit) continue;
    for (const s of segs) addName(key(s.x1, s.y1), hit.name, hit.line);
  }
  for (const flag of flags) {
    for (const p of flag.sym.pins) {
      const abs = transformPin(p.x, p.y, flag.comp);
      addName(key(abs.x, abs.y), flag.sym.globalNetName, flag.line);
    }
  }

  // ---- 归并成网络 ----
  const byRoot = new Map();
  for (const p of pins) {
    const root = uf.find(key(p.x, p.y));
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root).push(p);
  }

  // 几何分组
  const rawNets = [];
  for (const [root, list] of byRoot) {
    const names = [...(namesByRoot.get(root) ?? [])].sort();
    rawNets.push({
      name: names[0] ?? '',
      line: lineByNameRoot.get(root) ?? list[0].line,
      pins: list.map((p) => ({
        raw: `${p.ref}-${p.pin} ${p.symbolPin}`,
        line: p.line,
        ref: p.ref,
        pin: p.pin,
        symbolPin: p.symbolPin,
        type: p.type,
        srcFile: p.srcFile,
        srcLine: p.srcLine,
        component: p.comp,
      })),
    });
  }

  // 按名字合并：原理图里同名网络就是同一个网络，几何上可以是分散的岛
  // （靠网络标签 / 电源符号连起来，而不是靠导线画在一起）。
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
      // 去重：同一器件同一引脚不重复计入
      const seen = new Set(prev.pins.map((p) => `${p.ref}\u0000${p.pin}`));
      for (const p of n.pins) {
        const k = `${p.ref}\u0000${p.pin}`;
        if (seen.has(k)) continue;
        seen.add(k);
        prev.pins.push(p);
      }
    }
  }

  // 无名且只有 1 个引脚的组 = 一个没接的引脚，不是网络。
  // 客户端导出的网表也不列它。保留下来只会让 CH-11 把每个空引脚都报一遍。
  const finalNets = nets.filter((n) => n.name || n.pins.length >= 2);

  for (const n of finalNets) for (const p of n.pins) p.component.nets.push(n.name);

  // 只有导线没有引脚的分组不生成网络：那是画图留下的残线，
  // 单页网表里看不出来，报出来只会是噪声。记个数给统计用。
  let strayWireGroups = 0;
  for (const [node] of uf.parent) {
    if (uf.find(node) !== node) continue;
    if (byRoot.has(node)) continue;
    strayWireGroups += 1;
  }

  const byDesignator = new Map();
  for (const c of components) {
    if (!byDesignator.has(c.designator)) byDesignator.set(c.designator, []);
    byDesignator.get(c.designator).push(c);
  }

  return {
    file: relativePath,
    pageTitle: project.metaOf(pageDoc)?.title ?? '',
    schematicName,
    pageUuid: pageDoc.uuid,
    // 所属原理图。跨页网络只在同一份原理图内成立，不同原理图（例如两个修订版）之间不共享网络。
    schematicUuid: project.metaOf(pageDoc)?.schematic ?? null,
    components,
    nets: finalNets,
    byDesignator,
    netsByName: new Map(finalNets.filter((n) => n.name).map((n) => [n.name, n])),
    strayWireGroups,
    problems,
    getComponent(ref) {
      const list = byDesignator.get(ref);
      return list && list.length === 1 ? list[0] : null;
    },
  };
}

/** 工程的所有图页各建一张图 */
export function buildGraphsFromProject(project) {
  return project.byType('SCH_PAGE').map((doc) => buildPageGraph(project, doc));
}
