// 工程登记表：把用户加进来的工程目录记下来，下次还在。
// 存在 <home>/projects.json，home 默认是启动目录下的 .boardwrench。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';

const FILE = 'projects.json';

export function loadStore(home) {
  if (!existsSync(home)) mkdirSync(home, { recursive: true });
  const file = join(home, FILE);
  if (!existsSync(file)) return { version: 1, projects: [], lastPath: null };
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return {
      version: 1,
      projects: Array.isArray(data.projects) ? data.projects.filter((p) => p && p.path) : [],
      lastPath: data.lastPath ?? null,
    };
  } catch {
    return { version: 1, projects: [], lastPath: null };
  }
}

export function saveStore(home, store) {
  if (!existsSync(home)) mkdirSync(home, { recursive: true });
  writeFileSync(join(home, FILE), `${JSON.stringify(store, null, 2)}\n`, 'utf8');
}

export function addProject(store, absPath) {
  const path = resolve(absPath);
  const now = new Date().toISOString();
  const exist = store.projects.find((p) => p.path === path);
  if (exist) {
    exist.lastOpenedAt = now;
    return { project: exist, added: false };
  }
  const project = { path, name: basename(path), addedAt: now, lastOpenedAt: now };
  store.projects.unshift(project);
  return { project, added: true };
}

export function removeProject(store, absPath) {
  const path = resolve(absPath);
  const before = store.projects.length;
  store.projects = store.projects.filter((p) => p.path !== path);
  if (store.lastPath === path) store.lastPath = null;
  return before !== store.projects.length;
}

export function touchProject(store, absPath) {
  const path = resolve(absPath);
  const p = store.projects.find((x) => x.path === path);
  if (p) p.lastOpenedAt = new Date().toISOString();
  store.lastPath = path;
}
