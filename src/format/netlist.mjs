// Protel2 网表解析。
// 格式来自实测（samples/real-01）：器件块 [ key/value… * ]，网络块 ( 网络名 引脚行… )
// 每条记录都带行号，报告里的证据靠它点回原处。

const COMPONENT_END = new Set(['*', ']']);

/**
 * @typedef {Object} NetlistPin
 * @property {string} raw        原始行
 * @property {number} line       1 起的行号
 * @property {string|null} ref   位号（可能含 '-'，如 TYPE-C）
 * @property {string|null} pin   引脚号
 * @property {string|null} symbolPin 引脚名（如 VOUT / GND）
 * @property {string|null} type  电气类型（Passive / Input / Output / Power …）
 */

/**
 * @typedef {Object} NetlistComponent
 * @property {Record<string,string>} attrs
 * @property {Record<string,number>} attrLines 每个属性的行号
 * @property {number} line 器件块起始行
 */

/**
 * @typedef {Object} Netlist
 * @property {NetlistComponent[]} components
 * @property {{name:string,line:number,pins:NetlistPin[]}[]} nets
 * @property {{code:string,message:string,line:number}[]} problems 解析阶段发现的问题
 */

/**
 * 把 `TYPE-C-0` 拆成 { ref: 'TYPE-C', pin: '0' }。
 * 位号自带 '-'，所以只能用已知位号做最长前缀匹配，匹配不上才退回按最后一个 '-' 切。
 */
export function splitRefPin(token, knownDesignators) {
  if (!token) return { ref: null, pin: null };
  const candidates = knownDesignators
    .filter((d) => d && token.startsWith(`${d}-`))
    .sort((a, b) => b.length - a.length);
  if (candidates.length > 0) {
    const ref = candidates[0];
    return { ref, pin: token.slice(ref.length + 1) };
  }
  const m = token.match(/^(.*)-([A-Za-z0-9]+)$/);
  if (m) return { ref: m[1], pin: m[2] };
  return { ref: token, pin: null };
}

/** 解析一行引脚：`位号-引脚 符号-引脚名 类型` */
export function parsePinLine(raw, line, knownDesignators) {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 2) {
    return { raw: raw.trim(), line, ref: null, pin: null, symbolPin: null, type: null };
  }
  const type = tokens[tokens.length - 1];
  const first = tokens[0];
  const middle = tokens.slice(1, -1).join(' ');
  const { ref, pin } = splitRefPin(first, knownDesignators);
  let symbolPin = middle || null;
  const idx = middle.lastIndexOf('-');
  if (idx > 0) symbolPin = middle.slice(idx + 1);
  return { raw: raw.trim(), line, ref, pin, symbolPin, type };
}

/**
 * @param {string} text
 * @returns {Netlist}
 */
export function parseProtel2(text) {
  const lines = text.split(/\r?\n/);
  /** @type {NetlistComponent[]} */
  const components = [];
  /** @type {{name:string,line:number,raw:string[],pinsRaw:{raw:string,line:number}[]}[]} */
  const rawNets = [];
  /** @type {{code:string,message:string,line:number}[]} */
  const problems = [];

  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();

    if (trimmed === '[') {
      const startLine = i + 1;
      /** @type {Record<string,string>} */ const attrs = {};
      /** @type {Record<string,number>} */ const attrLines = {};
      i += 1;
      while (i < lines.length && !COMPONENT_END.has(lines[i].trim())) {
        const key = lines[i].trim();
        const value = i + 1 < lines.length ? lines[i + 1].trim() : '';
        if (key === '') {
          // 空 key 说明上一对的 value 缺失，跳过而不是错位
          i += 1;
          continue;
        }
        attrs[key] = value;
        attrLines[key] = i + 1;
        i += 2;
      }
      while (i < lines.length && lines[i].trim() !== ']') i += 1;
      if (!attrs.DESIGNATOR) {
        problems.push({ code: 'COMPONENT_NO_DESIGNATOR', message: '器件块缺少 DESIGNATOR', line: startLine });
      }
      components.push({ attrs, attrLines, line: startLine });
      i += 1;
      continue;
    }

    if (trimmed === '(') {
      const startLine = i + 1;
      i += 1;
      while (i < lines.length && lines[i].trim() === '') i += 1;
      const name = i < lines.length ? lines[i].trim() : '';
      const nameLine = i + 1;
      i += 1;
      /** @type {{raw:string,line:number}[]} */ const pinsRaw = [];
      while (i < lines.length && lines[i].trim() !== ')') {
        if (lines[i].trim() !== '') pinsRaw.push({ raw: lines[i], line: i + 1 });
        i += 1;
      }
      rawNets.push({ name, line: nameLine, raw: [], pinsRaw });
      if (startLine === nameLine) {
        problems.push({ code: 'NET_NO_NAME', message: '网络块缺少网络名', line: startLine });
      }
      i += 1;
      continue;
    }

    i += 1;
  }

  const knownDesignators = components.map((c) => c.attrs.DESIGNATOR).filter(Boolean);
  const nets = rawNets.map((n) => ({
    name: n.name,
    line: n.line,
    pins: n.pinsRaw.map((p) => parsePinLine(p.raw, p.line, knownDesignators)),
  }));

  return { components, nets, problems };
}
