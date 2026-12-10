// 检查清单目录：直接读 docs/checks.md，保持"唯一来源"。
// 用途：报告与界面要如实告诉用户「13 条里哪 8 条已实现、哪 5 条还没做」，
// 不能再把 8 条的结果包装成整套体检。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

let cache = null;

/** @returns {{id:string,name:string,criterion:string,falsePositive:string,data:string,status:string}[]} */
export function checkCatalog() {
  if (cache) return cache;
  const text = readFileSync(join(ROOT, 'docs', 'checks.md'), 'utf8');
  cache = text
    .split(/\r?\n/)
    .filter((line) => line.startsWith('| CH-'))
    .map((line) =>
      line
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cell.trim()),
    )
    .map(([id, name, criterion, falsePositive, data, status]) => ({ id, name, criterion, falsePositive, data, status }));
  return cache;
}

/**
 * 已实现 vs 未实现。已实现以「本轮真正跑过的检查」为准，
 * 这样新增检查忘了注册也会被报告暴露出来。
 * @param {{meta:{id:string}}[]} results
 */
export function coverageReport(results) {
  const catalog = checkCatalog();
  const ran = new Set((results ?? []).map((r) => r.meta?.id));
  const implemented = catalog.filter((c) => ran.has(c.id));
  const missing = catalog.filter((c) => !ran.has(c.id));
  return {
    total: catalog.length,
    implemented,
    missing,
    implementedIds: implemented.map((c) => c.id),
    missingIds: missing.map((c) => c.id),
  };
}
