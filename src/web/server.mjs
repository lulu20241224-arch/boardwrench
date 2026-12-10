// 本地 Web 服务。零依赖：只用 node:http。
// 只监听 127.0.0.1。可访问的工程 = 启动根目录内自动扫到的 ∪ 用户手动加进来并登记过的。
import { createServer } from 'node:http';
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve, relative, sep, basename, dirname } from 'node:path';
import { homedir } from 'node:os';

import { analyzeProject } from '../cli/main.mjs';
import { analyzeTarget, detectKind, findBomFiles, readBomFiles } from '../analysis/target.mjs';
import { inspectEprj2 } from '../format/eprj2.mjs';
import { checks } from '../checks/index.mjs';
import { checkCatalog, coverageReport } from '../checks/catalog.mjs';
import { coverageOf, statusOf } from '../report/status.mjs';
import { resolveProvider } from '../ai/config.mjs';
import { arbitrate } from '../ai/arbitrate.mjs';
import { runAgent } from '../agent/run.mjs';
import { mergeFindings } from '../agent/validate.mjs';
import { answerQuestion } from '../ai/explain.mjs';
import { loadStore, saveStore, addProject, removeProject, touchProject } from './store.mjs';
import { renderApp } from './ui.mjs';
import { renderMarkdown } from '../report/markdown.mjs';
import { renderHtml } from '../report/html.mjs';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';

const VERSION = (() => {
  try {
    return JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
})();

const json = (res, code, data) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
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
      } catch {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

/** 目录里有没有工程（.eprj3 清单 或 .eprj2/.eprj 文件）；有就返回它的名字 */
export function manifestOf(dir) {
  try {
    const names = readdirSync(dir);
    const m = names.find((n) => n.endsWith('.eprj3'));
    if (m) return m.replace(/\.eprj3$/, '');
    const e2 = names.filter((n) => /\.(eprj2|eprj)$/i.test(n)).sort();
    if (e2.length === 1) return e2[0].replace(/\.(eprj2|eprj)$/i, '');
    if (e2.length > 1) return basename(dir);
    return null;
  } catch {
    return null;
  }
}

async function countEprj2Pages(dir) {
  let n = 0;
  try {
    for (const name of readdirSync(dir)) {
      if (!/\.(eprj2|eprj)$/i.test(name)) continue;
      const d = await inspectEprj2(join(dir, name));
      n += (d.docTypes?.['1'] ?? 0) || 0;
    }
  } catch {
    /* 忽略 */
  }
  return n;
}

function countPages(dir) {
  let n = 0;
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name.startsWith('.')) continue;
      const full = join(d, name);
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(full);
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

/** 扫描根目录下的工程（最多三层） */
export function findProjects(root) {
  const out = [];
  const scan = (dir, depth) => {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    // 有 .eprj3 清单，或者装着 .eprj2/.eprj，都算一个工程目录
    // 有 .eprj3 清单，或者装着 .eprj2/.eprj，都算一个工程目录；但仍继续往下找，避免父目录挡住子工程
    // 根目录本身不算工程（它只是扫描起点），只在子目录里找
    const isProject =
      names.some((n) => n.endsWith('.eprj3')) || names.some((n) => /\.(eprj2|eprj)$/i.test(n));
    if (isProject && depth > 0) out.push(resolve(dir));
    if (depth >= 3) return;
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
  return out;
}

/** 嵌套文件树；只出目录与文件，隐藏点开头的 */
export function projectTree(dir, findings = []) {
  const hits = new Set(
    findings.map((f) => String(f.evidence?.[0]?.file ?? '').replace(/\\/g, '/')).filter(Boolean),
  );
  const walk = (d) => {
    const dirs = [];
    const files = [];
    let names = [];
    try {
      names = readdirSync(d).sort();
    } catch {
      return [];
    }
    for (const name of names) {
      if (name.startsWith('.')) continue;
      const full = join(d, name);
      const rel = relative(dir, full).split(sep).join('/');
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        dirs.push({ type: 'dir', name, path: rel, children: walk(full) });
      } else {
        files.push({ type: 'file', name, path: rel, highlight: hits.has(rel) });
      }
    }
    return [...dirs, ...files];
  };
  return walk(dir);
}

/**
 * @param {object} opts
 * @param {string} [opts.root] 自动扫描的根目录
 * @param {string} [opts.home] 登记表目录
 */
export function createApp({ root = process.cwd(), home = null, provider = undefined, cacheDir = null, fetchImpl = undefined } = {}) {
  const rootAbs = resolve(root);
  const homeDir = home ? resolve(home) : join(process.cwd(), '.boardwrench');
  const ai = provider === undefined ? resolveProvider() : provider;

  // 本地服务只该被本机页面访问。校验 Host/Origin 是防 DNS rebinding 的最低成本手段：
  // 恶意网页把自己的域名解析到 127.0.0.1 后，浏览器仍会带 Origin。
  const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
  const hostnameOf = (host) => String(host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  const checkOrigin = (req) => {
    const host = String(req.headers.host ?? '');
    if (host && !LOCAL_HOSTS.has(hostnameOf(host))) return `拒绝访问：Host 不是本机地址（${host}）`;
    const origin = req.headers.origin;
    if (origin && req.method !== 'GET') {
      try {
        const u = new URL(origin);
        if (!LOCAL_HOSTS.has(u.hostname.toLowerCase())) return `拒绝访问：跨站请求来源 ${origin}`;
      } catch {
        return `拒绝访问：Origin 不合法（${origin}）`;
      }
    }
    return null;
  };

  // 内存里的报告索引：/api/report 直接吐刚写的那份，不再重跑一遍分析。
  const reportIndex = new Map();

  const store = loadStore(homeDir);
  const persist = () => saveStore(homeDir, store);

  /** 工程条目：登记过的 + 根目录扫到的 */
  const listProjects = () => {
    const seen = new Set();
    const items = [];
    for (const p of store.projects) {
      const exists = existsSync(p.path);
      const manifest = exists ? manifestOf(p.path) : null;
      seen.add(p.path);
      items.push({
        id: p.path,
        name: manifest || p.name,
        parent: basename(dirname(p.path)),
        path: p.path,
        source: 'added',
        exists,
        valid: Boolean(manifest),
        pages: exists && manifest ? countPages(p.path) : 0,
        format: exists ? detectKind(p.path).kind : null,
        lastOpenedAt: p.lastOpenedAt ?? null,
      });
    }
    for (const abs of findProjects(rootAbs)) {
      if (seen.has(abs)) continue;
      items.push({
        id: abs,
        name: manifestOf(abs) || basename(abs),
        parent: basename(dirname(abs)),
        path: abs,
        source: 'scanned',
        exists: true,
        valid: true,
        pages: countPages(abs),
        format: detectKind(abs).kind,
        lastOpenedAt: null,
      });
    }
    // 排序：最近打开过的在前；都没打开过时页数多的在前（有两个页的真实工程更容易一眼看出东西）
    items.sort((a, b) => {
      const t = String(b.lastOpenedAt ?? '').localeCompare(String(a.lastOpenedAt ?? ''));
      if (t !== 0) return t;
      if (b.pages !== a.pages) return b.pages - a.pages;
      return a.name.localeCompare(b.name);
    });
    return items;
  };

  /** 给还没算页数的条目补上页数（.eprj2 目录要读诊断） */
  const withPages = async (items) => {
    for (const it of items) {
      if (!it.exists) continue;
      const kind = detectKind(it.path);
      if (kind.kind === 'eprj2' && it.pages === 0) it.pages = await countEprj2Pages(it.path);
    }
    return items;
  };

  /** 校验并返回工程绝对路径 */
  const resolveProject = (id) => {
    if (!id) throw new Error('缺少工程 id');
    const abs = resolve(String(id));
    const known = store.projects.some((p) => p.path === abs);
    const inRoot = abs === rootAbs || abs.startsWith(rootAbs + sep);
    if (!known && !inRoot) throw new Error('这个工程没有登记，也不是启动目录下的工程');
    if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new Error('工程目录不存在');
    if (!manifestOf(abs)) throw new Error('这个目录里既没有 .eprj3 清单，也没有 .eprj2 工程文件');
    return abs;
  };

  /** 报告落盘到 <home>/reports/<slug>/，返回路径。slug 用于后续直接取回同一份报告。 */
  const writeReports = (ctx, projectName) => {
    const slug = `${String(projectName).replace(/[^\w\u4e00-\u9fa5-]+/g, '-')}-${createHash('sha1').update(ctx.pages?.[0]?.file ?? projectName).digest('hex').slice(0, 6)}`;
    const dir = join(homeDir, 'reports', slug);
    try {
      mkdirSync(dir, { recursive: true });
      const generatedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const payload = {
        generatedAt,
        version: VERSION,
        inputs: ctx.inputs,
        results: ctx.results,
        findings: ctx.findings,
        summary: ctx.summary,
        bomFile: ctx.bom?.file ?? null,
        bomPage: ctx.bomPage ?? null,
        agent: ctx.agent ?? null,
        agentReason: ctx.agentReason ?? null,
      };
      const mdPath = join(dir, 'REPORT.md');
      const htmlPath = join(dir, 'REPORT.html');
      writeFileSync(mdPath, renderMarkdown(payload), 'utf8');
      writeFileSync(htmlPath, renderHtml(payload), 'utf8');
      reportIndex.set(slug, { mdPath, htmlPath });
      return { slug, dir, md: mdPath, html: htmlPath };
    } catch {
      return null;
    }
  };

  /** 统一的「分析一个目录」入口：自动带上目录里现成的 BOM，保证界面与 CLI 同结论。 */
  const analyzeDir = async (abs) => {
    const kind = detectKind(abs).kind;
    const boms = readBomFiles(findBomFiles(abs));
    const ctx = kind === 'eprj3' ? analyzeProject(abs, { boms }) : await analyzeTarget(abs, { boms });
    return { kind, ctx, boms };
  };

  const handler = async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'no-referrer');
    const denied = checkOrigin(req);
    if (denied) {
      json(res, 403, { error: denied });
      return;
    }

    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname;

    if (req.method === 'GET' && p === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(renderApp({ version: VERSION }));
      return;
    }

    if (req.method === 'GET' && p === '/api/env') {
      const catalog = checkCatalog();
      const implemented = new Set(checks.map((c) => c.meta.id));
      json(res, 200, {
        version: VERSION,
        model: ai ? ai.label : null,
        providerSource: ai ? ai.source : null,
        root: rootAbs,
        home: homeDir,
        checks: checks.map((c) => ({ id: c.meta.id, title: c.meta.title })),
        unimplemented: catalog.filter((c) => !implemented.has(c.id)).map((c) => ({ id: c.id, title: c.name, status: c.status })),
        coverage: { implemented: implemented.size, total: catalog.length },
        privacy: ai ? '追问与误报仲裁会把器件/网络摘要发送到模型服务' : null,
      });
      return;
    }

    if (req.method === 'GET' && p === '/api/projects') {
      json(res, 200, { projects: await withPages(listProjects()), lastId: store.lastPath ?? null });
      return;
    }

    if (req.method === 'POST' && p === '/api/projects/add') {
      const body = await readBody(req);
      const raw = String(body.path ?? '').trim();
      if (!raw) throw new Error('请填写工程目录路径');
      const abs = resolve(raw);
      if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new Error('目录不存在');
      const manifest = manifestOf(abs);
      if (!manifest) throw new Error('这个目录里既没有 .eprj3 清单，也没有 .eprj2 工程文件');
      const { project } = addProject(store, abs);
      touchProject(store, project.path);
      persist();
      json(res, 200, {
        project: {
          id: project.path,
          name: manifest,
          parent: basename(dirname(project.path)),
          path: project.path,
          source: 'added',
          exists: true,
          valid: true,
          pages: countPages(project.path),
          format: detectKind(project.path).kind,
          lastOpenedAt: project.lastOpenedAt,
        },
      });
      return;
    }

    if (req.method === 'POST' && p === '/api/projects/remove') {
      const body = await readBody(req);
      const removed = removeProject(store, String(body.id ?? ''));
      if (removed) persist();
      json(res, 200, { removed, projects: await withPages(listProjects()) });
      return;
    }

    if (req.method === 'POST' && p === '/api/projects/open') {
      const body = await readBody(req);
      const abs = resolveProject(body.id);
      touchProject(store, abs);
      persist();
      json(res, 200, { id: abs, name: manifestOf(abs), tree: projectTree(abs, []) });
      return;
    }

    if (req.method === 'GET' && p === '/api/browse') {
      const raw = url.searchParams.get('path') || homedir();
      const abs = resolve(raw);
      if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new Error('目录不存在');
      let names = [];
      try {
        names = readdirSync(abs).sort();
      } catch {
        throw new Error('没有权限读取这个目录');
      }
      const dirs = [];
      for (const name of names) {
        if (name.startsWith('.') || name === 'node_modules') continue;
        const full = join(abs, name);
        try {
          if (!statSync(full).isDirectory()) continue;
        } catch {
          continue;
        }
        const manifest = manifestOf(full);
        dirs.push({ name, path: full, isProject: Boolean(manifest) });
      }
      json(res, 200, {
        path: abs,
        parent: dirname(abs) === abs ? null : dirname(abs),
        isProject: Boolean(manifestOf(abs)),
        dirs,
      });
      return;
    }

    if (req.method === 'POST' && p === '/api/check') {
      const body = await readBody(req);
      const abs = resolveProject(body.id ?? body.path);
      const { kind, ctx, boms } = await analyzeDir(abs);
      const projectName = manifestOf(abs) || basename(abs);
      const reports = writeReports(ctx, projectName);
      const results = ctx.results ?? [];
      json(res, 200, {
        project: projectName,
        reports,
        pages: ctx.pages.map((x) => ({ label: x.label, components: x.components, nets: x.nets, bomMatched: Boolean(x.bomMatched), coverage: coverageOf(x.results ?? []) })),
        totalComponents: ctx.pages.reduce((n, x) => n + x.components, 0),
        totalNets: ctx.pages.reduce((n, x) => n + x.nets, 0),
        findings: ctx.findings,
        summary: ctx.summary,
        statuses: results.map((r) => ({ id: r.meta.id, status: statusOf(r).key, label: statusOf(r).label })),
        coverage: coverageOf(results),
        catalog: coverageReport(results),
        bomFile: ctx.bom?.file ?? null,
        bomPage: ctx.bomPage ?? null,
        autoBoms: boms.map((b) => b.file),
        problems: ctx.project?.problems ?? (ctx.graphs ?? []).flatMap((g) => g.problems ?? []),
        skipped: ctx.skipped ?? [],
        format: kind,
        tree: projectTree(abs, ctx.findings),
      });
      return;
    }

    if (req.method === 'POST' && p === '/api/analyze') {
      const body = await readBody(req);
      const abs = resolveProject(body.id ?? body.path);
      const projectName = manifestOf(abs) || basename(abs);
      const { kind, ctx, boms } = await analyzeDir(abs);
      const send = sse(res);

      const basePayload = () => ({
        project: projectName,
        pages: ctx.pages.map((x) => ({ label: x.label, components: x.components, nets: x.nets, bomMatched: Boolean(x.bomMatched), coverage: coverageOf(x.results ?? []) })),
        totalComponents: ctx.pages.reduce((n, x) => n + x.components, 0),
        totalNets: ctx.pages.reduce((n, x) => n + x.nets, 0),
        findings: ctx.findings,
        summary: ctx.summary,
        statuses: (ctx.results ?? []).map((r) => ({ id: r.meta.id, status: statusOf(r).key, label: statusOf(r).label })),
        coverage: coverageOf(ctx.results ?? []),
        catalog: coverageReport(ctx.results ?? []),
        bomFile: ctx.bom?.file ?? null,
        bomPage: ctx.bomPage ?? null,
        autoBoms: boms.map((b) => b.file),
        problems: ctx.project?.problems ?? (ctx.graphs ?? []).flatMap((g) => g.problems ?? []),
        skipped: ctx.skipped ?? [],
        format: kind,
        agent: null,
        agentReason: null,
        tree: projectTree(abs, ctx.findings),
      });

      send({ type: 'baseline', data: basePayload() });

      let agent = null;
      let reason = null;
      if (!ai) {
        reason = '未配置模型：本次只有确定性工具基线，不是 Agent 分析';
        send({ type: 'agent_skipped', reason });
      } else {
        const r = await runAgent({
          ctx,
          provider: ai,
          maxSteps: Math.max(1, Math.min(12, Number(body.steps) || 7)),
          fetchImpl: fetchImpl ?? fetch,
          onEvent: (ev) => send(ev),
        });
        agent = r.agent;
        reason = r.reason;
      }

      ctx.agent = agent;
      ctx.agentReason = agent ? null : reason;
      if (agent) ctx.findings = mergeFindings(ctx.findings, agent.findings);
      const reports = writeReports(ctx, projectName);
      send({ type: 'done', data: { ...basePayload(), findings: ctx.findings, tree: projectTree(abs, ctx.findings), agent, agentReason: ctx.agentReason, reports } });
      res.end();
      return;
    }

    if (req.method === 'POST' && p === '/api/chat') {
      const body = await readBody(req);
      const abs = resolveProject(body.id ?? body.path);
      const { ctx } = await analyzeDir(abs);
      const send = sse(res);
      send({ type: 'status', text: `已读取 ${ctx.pages.length} 页` });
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

    if (req.method === 'POST' && p === '/api/arbitrate') {
      const body = await readBody(req);
      const abs = resolveProject(body.id ?? body.path);
      const { ctx } = await analyzeDir(abs);
      const send = sse(res);
      try {
        const { findings, stats } = await arbitrate(ctx.findings, {
          graphs: ctx.graphs ?? [],
          provider: ai,
          cacheDir: cacheDir ?? join(homeDir, 'ai-cache'),
          fetchImpl: fetchImpl ?? fetch,
          onEvent: (ev) => send(ev),
        });
        // 仲裁后必须重写报告：磁盘上的报告要和界面看到的一致，
        // 否则用户打开 REPORT.md 仍是降级前的结论。
        ctx.findings = findings;
        ctx.aiStats = stats;
        const reports = writeReports(ctx, manifestOf(abs) || basename(abs));
        send({ type: 'done', stats, findings, reports });
      } catch (e) {
        send({ type: 'error', text: String(e).slice(0, 300) });
      }
      res.end();
      return;
    }

    if (req.method === 'GET' && p === '/api/report') {
      const format = url.searchParams.get('format') === 'md' ? 'md' : 'html';
      // 优先吐刚写好的那一份（不重跑分析）；没带 slug 时保持旧行为。
      const slug = url.searchParams.get('slug');
      if (slug && reportIndex.has(slug)) {
        const entry = reportIndex.get(slug);
        const file = format === 'md' ? entry.mdPath : entry.htmlPath;
        try {
          const body = readFileSync(file, 'utf8');
          res.writeHead(200, { 'content-type': format === 'md' ? 'text/markdown; charset=utf-8' : 'text/html; charset=utf-8' });
          res.end(body);
          return;
        } catch {
          // 文件被删了就走重新分析
        }
      }
      const abs = resolveProject(url.searchParams.get('id'));
      const { ctx } = await analyzeDir(abs);
      const payload = {
        generatedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
        version: VERSION,
        inputs: ctx.inputs,
        results: ctx.results,
        findings: ctx.findings,
        summary: ctx.summary,
        bomFile: ctx.bom?.file ?? null,
        bomPage: ctx.bomPage ?? null,
        agent: ctx.agent ?? null,
        agentReason: ctx.agentReason ?? null,
      };
      const body = format === 'md' ? renderMarkdown(payload) : renderHtml(payload);
      res.writeHead(200, { 'content-type': format === 'md' ? 'text/markdown; charset=utf-8' : 'text/html; charset=utf-8' });
      res.end(body);
      return;
    }

    json(res, 404, { error: '没有这个接口' });
  };

  return createServer((req, res) => {
    handler(req, res).catch((e) => {
      try {
        json(res, 400, { error: String(e.message ?? e) });
      } catch {
        res.end();
      }
    });
  });
}

/** 启动并返回实际端口 */
export function startServer(opts = {}) {
  const server = createApp(opts);
  return new Promise((r) => {
    server.listen(opts.port ?? 0, '127.0.0.1', () => r({ server, port: server.address().port }));
  });
}
