// 本地 Web 服务。零依赖：只用 node:http。
// 只监听 127.0.0.1，只允许访问 --root 目录内的工程。
import { createServer } from 'node:http';
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve, relative, sep, basename } from 'node:path';

import { analyzeProject } from '../cli/main.mjs';
import { checks } from '../checks/index.mjs';
import { resolveProvider } from '../ai/config.mjs';
import { arbitrate } from '../ai/arbitrate.mjs';
import { answerQuestion } from '../ai/explain.mjs';
import { renderApp } from './ui.mjs';

const VERSION = (() => {
  try {
    return JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
})();

const json = (res, code, data) => {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
};

const sse = (res) => {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
  });
  return (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
};

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 1_000_000) reject(new Error('请求体过大'));
      else chunks.push(c);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolveBody({});
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

/** 找出 root 下含 *.eprj3 清单的目录（最多两层，避免扫全盘） */
export function findProjects(root) {
  const out = [];
  const scan = (dir, depth) => {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    const manifests = names.filter((n) => n.endsWith('.eprj3'));
    if (manifests.length > 0) {
      const rel = relative(root, dir).split(sep).join('/') || '.';
      out.push({ name: basename(dir), path: rel, manifest: manifests[0], pages: countPages(dir) });
      return;
    }
    if (depth >= 2) return;
    for (const n of names) {
      if (n.startsWith('.') || n === 'node_modules') continue;
      const full = join(dir, n);
      try {
        if (statSync(full).isDirectory()) scan(full, depth + 1);
      } catch {
        /* 跳过 */
      }
    }
  };
  scan(root, 0);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function countPages(dir) {
  let n = 0;
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.esch2')) n += 1;
    }
  };
  try {
    walk(dir);
  } catch {
    /* 忽略 */
  }
  return n;
}

function projectTree(dir, findings) {
  const hits = new Set(
    findings.map((f) => String(f.evidence?.[0]?.file ?? '').replace(/\\/g, '/')).filter(Boolean),
  );
  const nodes = [];
  const walk = (d) => {
    const names = readdirSync(d).sort();
    for (const name of names) {
      if (name.startsWith('.')) continue;
      const full = join(d, name);
      const rel = relative(dir, full).split(sep).join('/');
      if (statSync(full).isDirectory()) {
        nodes.push({ type: 'dir', name, path: rel });
        walk(full);
      } else {
        nodes.push({ type: 'file', name, path: rel, highlight: hits.has(rel) });
      }
    }
  };
  walk(dir);
  return nodes;
}

/**
 * @param {object} opts
 * @param {string} [opts.root] 允许访问的根目录
 * @param {object|null} [opts.provider] 注入模型（测试用）
 * @param {string|null} [opts.cacheDir]
 */
export function createApp({ root = process.cwd(), provider = undefined, cacheDir = null, fetchImpl = undefined } = {}) {
  const rootAbs = resolve(root);
  const ai = provider === undefined ? resolveProvider() : provider;

  /** 把请求里的相对路径限制在 root 内 */
  const safeDir = (relPath) => {
    const abs = resolve(rootAbs, relPath || '.');
    if (abs !== rootAbs && !abs.startsWith(rootAbs + sep)) throw new Error('越界路径');
    if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new Error('目录不存在');
    return abs;
  };

  const handler = async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(renderApp({ version: VERSION }));
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/env') {
        json(res, 200, {
          version: VERSION,
          model: ai ? ai.label : null,
          providerSource: ai ? ai.source : null,
          checks: checks.map((c) => ({ id: c.meta.id, title: c.meta.title })),
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/projects') {
        json(res, 200, { projects: findProjects(rootAbs) });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/project') {
        const dir = safeDir(url.searchParams.get('path'));
        const title = readProjectTitle(dir);
        json(res, 200, { path: url.searchParams.get('path'), title, tree: projectTree(dir, []) });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/check') {
        const body = await readBody(req);
        const dir = safeDir(body.path);
        const ctx = analyzeProject(dir);
        json(res, 200, {
          project: basename(dir),
          pages: ctx.pages.map((p) => ({ label: p.label, components: p.components, nets: p.nets })),
          totalComponents: ctx.pages.reduce((n, p) => n + p.components, 0),
          totalNets: ctx.pages.reduce((n, p) => n + p.nets, 0),
          findings: ctx.findings,
          summary: ctx.summary,
          problems: ctx.project?.problems ?? [],
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/chat') {
        const body = await readBody(req);
        const dir = safeDir(body.path);
        const ctx = analyzeProject(dir);
        const send = sse(res);
        send({ type: 'status', text: '已读取 ' + ctx.pages.length + ' 页' });
        try {
          await answerQuestion({
            provider: ai,
            question: String(body.question ?? ''),
            result: ctx,
            graphs: ctx.graphs ?? [],
            history: Array.isArray(body.history) ? body.history : [],
            onDelta: (text) => send({ type: 'delta', text }),
            fetchImpl: fetchImpl ?? fetch,
          });
          send({ type: 'done' });
        } catch (e) {
          send({ type: 'error', text: String(e).slice(0, 300) });
        }
        res.end();
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/arbitrate') {
        const body = await readBody(req);
        const dir = safeDir(body.path);
        const ctx = analyzeProject(dir);
        const send = sse(res);
        try {
          const { findings, stats } = await arbitrate(ctx.findings, {
            graphs: ctx.graphs ?? [],
            provider: ai,
            cacheDir,
            fetchImpl: fetchImpl ?? fetch,
            onEvent: (ev) => send(ev),
          });
          ctx.findings = findings;
          send({ type: 'done', stats });
        } catch (e) {
          send({ type: 'error', text: String(e).slice(0, 300) });
        }
        res.end();
        return;
      }

      json(res, 404, { error: '没有这个接口' });
    } catch (e) {
      json(res, 400, { error: String(e.message ?? e) });
    }
  };

  return createServer((req, res) => {
    handler(req, res).catch((e) => {
      try {
        json(res, 500, { error: String(e.message ?? e) });
      } catch {
        res.end();
      }
    });
  });
}

function readProjectTitle(dir) {
  try {
    const manifest = readdirSync(dir).find((n) => n.endsWith('.eprj3'));
    if (!manifest) return basename(dir);
    return manifest.replace(/\.eprj3$/, '');
  } catch {
    return basename(dir);
  }
}

/** 启动并返回实际端口 */
export function startServer(opts = {}) {
  const server = createApp(opts);
  const port = opts.port ?? 0;
  return new Promise((r) => {
    server.listen(port, '127.0.0.1', () => {
      r({ server, port: server.address().port });
    });
  });
}
