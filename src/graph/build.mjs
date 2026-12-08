// 把解析结果整理成检查用的图模型。只做索引，不做判断。

/**
 * @typedef {Object} GraphComponent
 * @property {string} designator
 * @property {string} parttype
 * @property {string} footprint
 * @property {string} device
 * @property {boolean} inBom
 * @property {boolean} toPcb
 * @property {Record<string,string>} attrs
 * @property {Record<string,number>} attrLines
 * @property {number} line
 * @property {string[]} nets 该器件出现在哪些网络里
 */

/**
 * @param {import('../format/netlist.mjs').Netlist} parsed
 * @param {string} file
 */
export function buildGraph(parsed, file) {
  /** @type {GraphComponent[]} */
  const components = parsed.components.map((c) => ({
    designator: c.attrs.DESIGNATOR ?? '',
    parttype: c.attrs.PARTTYPE ?? '',
    footprint: c.attrs.FOOTPRINT ?? '',
    device: c.attrs.Device ?? '',
    inBom: (c.attrs['Add into BOM'] ?? '').toLowerCase() === 'yes',
    toPcb: (c.attrs['Convert to PCB'] ?? '').toLowerCase() === 'yes',
    attrs: c.attrs,
    attrLines: c.attrLines,
    line: c.line,
    nets: [],
  }));

  const byDesignator = new Map();
  for (const c of components) {
    if (!byDesignator.has(c.designator)) byDesignator.set(c.designator, []);
    byDesignator.get(c.designator).push(c);
  }

  const nets = parsed.nets.map((n) => ({
    name: n.name,
    line: n.line,
    pins: n.pins.map((p) => {
      const owners = byDesignator.get(p.ref ?? '');
      const owner = owners && owners.length === 1 ? owners[0] : null;
      if (owner) owner.nets.push(n.name);
      return { ...p, component: owner };
    }),
  }));

  const netsByName = new Map(nets.map((n) => [n.name, n]));

  return {
    file,
    components,
    nets,
    byDesignator,
    netsByName,
    problems: parsed.problems ?? [],
    getComponent(ref) {
      const list = byDesignator.get(ref);
      return list && list.length === 1 ? list[0] : null;
    },
  };
}
