// 证据构造。每个检查都从这两个函数拿「文件 + 行号」，不要在检查里手写
// `{ file: graph.file, line: pin.line }`：直读 .eprj3 时引脚定义在符号库文档里，
// 拿图页文件名配符号行号会指到另一条记录上，等于证据链断了。
//
// 三种来源的优先级：
//   1. pin.srcFile/srcLine   符号库里的 PIN 记录（直读 .eprj3）
//   2. pin.line              本文件里的行（Protel2 网表 / v2 图页）
//   3. comp.line             器件记录所在行（兜底，绝不输出 undefined）

/**
 * @param {{file:string}} graph
 * @param {{srcFile?:string, srcLine?:number, line?:number}} pin
 * @param {string} text
 */
export function pinEvidence(graph, pin, text) {
  const file = pin?.srcFile || graph.file;
  const line = pin?.srcLine ?? pin?.line ?? null;
  return { file, line, text };
}

/**
 * 属性证据：CH-07 的耐压、CH-03 的字段都来自 DEVICE 库或图页 ATTR。
 * @param {{file:string}} graph
 * @param {{attrFiles?:Record<string,string>, attrLines?:Record<string,number>, line?:number}} comp
 * @param {string} field
 * @param {string} text
 */
export function attrEvidence(graph, comp, field, text) {
  const line = comp?.attrLines?.[field];
  if (line) return { file: comp.attrFiles?.[field] || graph.file, line, text };
  return { file: graph.file, line: comp?.line ?? null, text };
}
