// 把一张图压成模型能读的紧凑上下文。只给事实，不给结论。
export function summarizeGraph(graph, { maxComponents = 60, maxNets = 80 } = {}) {
  const lines = [];
  lines.push(`图页：${graph.pageTitle || graph.pageUuid?.slice(0, 8) || '?'}`);
  lines.push(`器件 ${graph.components.length} 个，网络 ${graph.nets.length} 条`);

  const comps = graph.components
    .slice(0, maxComponents)
    .map((c) => `${c.designator}(${c.parttype || '?'}${c.footprint ? `, ${c.footprint}` : ''})`);
  lines.push(`器件清单：${comps.join(' ')}${graph.components.length > maxComponents ? ' …' : ''}`);

  const nets = graph.nets
    .slice(0, maxNets)
    .map((n) => `${n.name || '(未命名)'}[${n.pins.length}]`);
  lines.push(`网络：${nets.join(' ')}${graph.nets.length > maxNets ? ' …' : ''}`);

  const unnamed = graph.nets.filter((n) => !n.name);
  if (unnamed.length > 0) {
    lines.push(
      `未命名网络 ${unnamed.length} 条：` +
        unnamed
          .slice(0, 10)
          .map((n) => `[${n.pins.map((p) => `${p.ref}-${p.pin}`).join(' ')}]`)
          .join(' '),
    );
  }
  return lines.join('\n');
}

/** 找出 fetch 相关的那条网络，展开它的全部引脚 */
export function expandRelated(graph, finding) {
  const text = [finding.subject, finding.reason, ...finding.evidence.map((e) => e.text)].join(' ');
  const out = [];

  for (const net of graph.nets) {
    if (!net.name) continue;
    if (!text.includes(net.name)) continue;
    out.push(
      `网络 ${net.name} 的全部引脚：` +
        net.pins.map((p) => `${p.ref}-${p.pin}${p.symbolPin ? `(${p.symbolPin})` : ''}`).join(' '),
    );
  }

  const designators = [...text.matchAll(/\b([A-Z][A-Z0-9_+-]{0,12}-\d+|\+?\d+V|[A-Z]{1,4}\d{1,3})\b/g)]
    .map((m) => m[1])
    .filter((d, i, arr) => arr.indexOf(d) === i);
  for (const d of designators) {
    const comp = graph.components.find((c) => c.designator === d);
    if (!comp) continue;
    const netsOf = graph.nets.filter((n) => n.pins.some((p) => p.ref === d));
    out.push(
      `器件 ${d}：型号 ${comp.parttype || '?'}，封装 ${comp.footprint || '?'}，所在网络 ${netsOf.map((n) => n.name || '(未命名)').join('、') || '无'}`,
    );
  }
  return out.join('\n');
}

/** 在若干张图里找出这条 finding 属于哪张（按证据文件名匹配） */
export function graphOf(graphs, finding) {
  const file = finding.evidence?.[0]?.file;
  if (!file) return graphs[0] ?? null;
  return graphs.find((g) => file.endsWith(g.pageTitle ? `${g.pageTitle}.esch2` : '\u0000')) ?? graphs[0] ?? null;
}
