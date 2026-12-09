// 界面：单文件 HTML，内联 CSS 与 JS，不引任何外部资源。
// 左边是可折叠的文件栏与工程管理，右边是对话框。
export function renderApp({ version }) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>板手 BoardWrench</title>
<style>
:root{
  --bg:#0f1115; --bg2:#151821; --bg3:#1b1f2a; --bg4:#232838; --line:#272c38;
  --fg:#e6e8ee; --fg2:#9aa3b2; --fg3:#6b7385;
  --accent:#5b9dff; --err:#ff6b6b; --warn:#f5b544; --ok:#4ade80; --info:#8b93a7;
  --mono:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;
}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif;display:flex;overflow:hidden}

/* ---------- 左栏 ---------- */
aside{width:284px;flex:0 0 284px;border-right:1px solid var(--line);background:var(--bg2);display:flex;flex-direction:column;min-height:0}
.brand{padding:14px 16px 11px;border-bottom:1px solid var(--line)}
.brand h1{margin:0;font-size:15px;letter-spacing:.01em}
.brand .sub{color:var(--fg3);font-size:11px;font-family:var(--mono);margin-top:2px}
.sec{display:flex;align-items:center;justify-content:space-between;padding:11px 14px 5px;color:var(--fg3);font-size:11px;letter-spacing:.08em;text-transform:uppercase}
.sec .mini{font-size:11.5px;color:var(--accent);background:none;border:none;cursor:pointer;padding:2px 4px;letter-spacing:0}
.sec .mini:hover{text-decoration:underline}
.plist{max-height:34vh;overflow:auto;padding:0 6px}
.proj{position:relative;padding:8px 26px 8px 12px;border-radius:7px;margin:2px;cursor:pointer;border:1px solid transparent}
.proj:hover{background:var(--bg3)}
.proj.on{background:#1d2740;border-color:#2b3d63}
.proj .pn{font-size:13px;color:var(--fg2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.proj.on .pn{color:#d7e5ff}
.proj .pm{font-size:11px;color:var(--fg3);font-family:var(--mono);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.proj .del{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:20px;height:20px;line-height:18px;text-align:center;border:none;border-radius:5px;background:none;color:var(--fg3);cursor:pointer;opacity:0}
.proj:hover .del{opacity:1}
.proj .del:hover{background:#3a1d1f;color:#ffb3b3}
.proj.missing .pn{color:#ff9b9b}

.tree{flex:1;overflow:auto;padding:2px 6px 10px;font-family:var(--mono);font-size:12px;min-height:0}
.tree .empty{color:var(--fg3);padding:8px 10px;font-family:inherit;font-size:12px}
details.dir>summary{list-style:none;cursor:pointer;color:var(--fg3);padding:3px 8px;border-radius:5px;user-select:none;display:flex;align-items:center;gap:5px}
details.dir>summary::-webkit-details-marker{display:none}
details.dir>summary:hover{background:var(--bg3);color:var(--fg2)}
details.dir[open]>summary{color:var(--fg2)}
details.dir>summary .car{display:inline-block;width:10px;color:var(--fg3);transition:transform .12s}
details.dir[open]>summary .car{transform:rotate(90deg)}
details.dir>div{padding-left:12px;border-left:1px solid #202533;margin-left:11px}
.tree .file{color:var(--fg2);padding:3px 8px;border-radius:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tree .file:hover{background:var(--bg3);color:var(--fg)}
.tree .file.hit{color:#ffd08a}
.tree .file.hit:before{content:"●";font-size:8px;vertical-align:2px;margin-right:5px;color:var(--warn)}
aside footer{padding:9px 14px;border-top:1px solid var(--line);color:var(--fg3);font-size:11px;font-family:var(--mono);line-height:1.7}

/* ---------- 右栏 ---------- */
main{flex:1;display:flex;flex-direction:column;min-width:0}
.top{height:44px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:10px;padding:0 16px;color:var(--fg2);font-size:12.5px}
.top .crumb{font-family:var(--mono);font-size:12px;color:var(--fg);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.top .pill{font-family:var(--mono);font-size:11px;border:1px solid var(--line);border-radius:999px;padding:2px 9px;color:var(--fg3);margin-left:auto}
.chat{flex:1;overflow:auto;padding:22px 24px 8px;min-height:0}
.msg{max-width:840px;margin:0 0 18px}
.msg .who{font-size:11.5px;color:var(--fg3);font-family:var(--mono);margin-bottom:5px;letter-spacing:.04em}
.msg.user .body{background:#1c2537;border:1px solid #26324a;border-radius:10px;padding:10px 14px;display:inline-block;max-width:100%}
.msg .body{white-space:pre-wrap;word-break:break-word}
.card{border:1px solid var(--line);border-left:3px solid var(--fg3);border-radius:8px;padding:12px 14px;margin:10px 0;background:var(--bg2)}
.card.error{border-left-color:var(--err)} .card.warn{border-left-color:var(--warn)}
.card.info{border-left-color:var(--info)}
.card h4{margin:0 0 4px;font-size:13.5px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.card .tag{font-family:var(--mono);font-size:10.5px;color:var(--fg3);border:1px solid var(--line);border-radius:4px;padding:0 5px}
.card .sev{font-size:10.5px;border-radius:4px;padding:0 6px}
.sev.error{background:#3a1d1f;color:#ffb3b3} .sev.warn{background:#3a2f18;color:#ffd68a} .sev.info{background:#222734;color:#a8b0c2}
.card .why{color:var(--fg2);font-size:13px;margin:4px 0 8px}
.card .lbl{color:var(--fg3);font-size:11px;margin:8px 0 3px;letter-spacing:.04em}
.card pre{margin:0;font-family:var(--mono);font-size:11.5px;color:#c7cede;background:#11151d;border:1px solid var(--line);border-radius:5px;padding:8px 10px;overflow:auto;white-space:pre-wrap}
.card .act{color:#cfe0ff;font-size:12.5px}
.card .ai{margin-top:8px;font-size:12px;color:#c9b6ff;border-top:1px dashed var(--line);padding-top:7px}
.composer{border-top:1px solid var(--line);padding:12px 16px 16px;background:var(--bg2)}
.chips{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.chip{font-size:12px;color:var(--fg2);border:1px solid var(--line);background:var(--bg3);border-radius:999px;padding:4px 11px;cursor:pointer}
.chip:hover{color:var(--fg);border-color:#3a4356}
.row{display:flex;gap:10px;align-items:flex-end}
textarea{flex:1;resize:none;height:52px;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:11px 12px;font:13.5px/1.5 inherit;outline:none}
textarea:focus{border-color:#33405a}
button.primary{height:52px;padding:0 20px;border-radius:8px;border:1px solid #2b3d63;background:#1d2740;color:#cfe0ff;font-size:13.5px;cursor:pointer}
button.primary:disabled{opacity:.45;cursor:default}
.cursor:after{content:"▌";color:var(--accent);animation:blink 1s steps(1) infinite}
@keyframes blink{50%{opacity:0}}
.empty{color:var(--fg3);text-align:center;margin-top:12vh;font-size:13px;line-height:2}
.empty b{color:var(--fg2);display:block;font-size:15px;margin-bottom:6px}

/* ---------- 添加工程弹窗 ---------- */
.modal{position:fixed;inset:0;background:rgba(6,8,12,.66);display:none;align-items:center;justify-content:center;z-index:20}
.modal.on{display:flex}
.box{width:620px;max-width:92vw;max-height:82vh;background:var(--bg2);border:1px solid var(--line);border-radius:12px;display:flex;flex-direction:column;overflow:hidden}
.box h3{margin:0;padding:15px 18px;font-size:14px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center}
.box h3 .x{border:none;background:none;color:var(--fg3);font-size:18px;cursor:pointer;line-height:1}
.box .hint{padding:10px 18px 0;color:var(--fg3);font-size:12px}
.pathbar{display:flex;gap:8px;padding:10px 18px}
.pathbar input{flex:1;background:var(--bg);border:1px solid var(--line);border-radius:7px;color:var(--fg);padding:8px 10px;font:12px var(--mono)}
.pathbar button{border:1px solid var(--line);background:var(--bg3);color:var(--fg2);border-radius:7px;padding:0 12px;cursor:pointer;font-size:12px}
.dirlist{flex:1;overflow:auto;padding:0 12px 8px;min-height:120px}
.dir{display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:6px;cursor:pointer;font:12.5px var(--mono);color:var(--fg2)}
.dir:hover{background:var(--bg3);color:var(--fg)}
.dir .badge{margin-left:auto;font-size:10px;color:#8fe0b0;border:1px solid #2c4a3a;border-radius:4px;padding:0 5px}
.box .foot{display:flex;gap:8px;justify-content:flex-end;padding:12px 18px;border-top:1px solid var(--line)}
.box .foot button{border-radius:7px;padding:8px 16px;font-size:12.5px;cursor:pointer;border:1px solid var(--line);background:var(--bg3);color:var(--fg2)}
.box .foot .ok{border-color:#2b3d63;background:#1d2740;color:#cfe0ff}
.toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#2a1d1d;border:1px solid #4a2b2b;color:#ffc9c9;padding:9px 16px;border-radius:8px;font-size:12.5px;opacity:0;transition:opacity .2s;z-index:30;pointer-events:none}
.toast.on{opacity:1}
</style></head>
<body>
<aside>
  <div class="brand"><h1>板手 BoardWrench</h1><div class="sub">v${version} · 电路板评审</div></div>
  <div class="sec"><span>工程</span><button class="mini" id="addBtn">+ 添加</button></div>
  <div class="plist" id="projects"></div>
  <div class="sec"><span>文件</span><span class="mini" id="treeHint" style="color:var(--fg3);font-size:11px"></span></div>
  <div class="tree" id="tree"><div class="empty">选一个工程</div></div>
  <footer id="env">加载中…</footer>
</aside>

<main>
  <div class="top"><span class="crumb" id="crumb">未选择工程</span><span class="pill" id="model">模型：—</span></div>
  <div class="chat" id="chat">
    <div class="empty"><b>从左栏选一个工程</b>点工程 → 自动跑一遍检查<br>然后可以直接问：这条为什么算问题？下一步改哪里？</div>
  </div>
  <div class="composer">
    <div class="chips">
      <span class="chip" data-q="检查这个工程">重新检查</span>
      <span class="chip" data-q="这些问题里哪个最该先修？">哪个最该先修</span>
      <span class="chip" data-q="逐条说明依据和下一步动作">逐条说明</span>
      <span class="chip" id="arb">跑一遍误报仲裁</span>
    </div>
    <div class="row">
      <textarea id="input" placeholder="问点什么，例如：CN2 为什么算问题？TXD 这根线该连到哪？"></textarea>
      <button class="primary" id="send">发送</button>
    </div>
  </div>
</main>

<div class="modal" id="modal">
  <div class="box">
    <h3>添加工程<button class="x" id="closeModal">×</button></h3>
    <div class="hint">选一个包含 <b>xxx.eprj3</b> 清单的文件夹。加进来的工程会被记住，下次打开还在列表里。</div>
    <div class="pathbar">
      <input id="browsePath" spellcheck="false">
      <button id="goBtn">跳转</button>
    </div>
    <div class="dirlist" id="dirlist"></div>
    <div class="foot">
      <button id="addCurrent" class="ok">添加这个文件夹</button>
      <button id="closeModal2">取消</button>
    </div>
  </div>
</div>
<div class="toast" id="toast"></div>

<script>
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));
const SEV = { error: '必须修', warn: '需要确认', info: '提示' };
const state = { projects: [], id: null, findings: [], history: [], busy: false, browse: null };

function el(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; }
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600);
}
async function api(path, body) {
  const opt = body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
  const res = await fetch(path, opt);
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || ('HTTP ' + res.status));
  return d;
}

/* ---------- 左栏：工程 ---------- */
async function loadProjects(autoOpen) {
  const d = await api('/api/projects');
  state.projects = d.projects;
  const box = $('#projects'); box.innerHTML = '';
  if (d.projects.length === 0) {
    box.appendChild(el('<div class="empty" style="text-align:left;margin:0;padding:8px 12px">还没有工程。点右上「+ 添加」。</div>'));
  }
  for (const p of d.projects) {
    const node = el('<div class="proj' + (p.id === state.id ? ' on' : '') + (p.exists ? '' : ' missing') + '" title="' + esc(p.path) + '">'
      + '<div class="pn">' + esc(p.name) + '</div>'
      + '<div class="pm">' + esc(p.parent) + ' · ' + p.pages + ' 页'
      + (p.source === 'scanned' ? ' · 扫描' : '') + (p.exists ? '' : ' · 目录不见了') + '</div>'
      + (p.source === 'added' ? '<button class="del" title="从列表移除">×</button>' : '')
      + '</div>');
    node.onclick = (e) => { if (e.target.classList.contains('del')) return; openProject(p); };
    const del = node.querySelector('.del');
    if (del) del.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm('从列表移除「' + p.name + '」？（不会删除磁盘上的文件）')) return;
      await api('/api/projects/remove', { id: p.id });
      if (state.id === p.id) { state.id = null; $('#chat').innerHTML = ''; $('#tree').innerHTML = '<div class="empty">选一个工程</div>'; $('#crumb').textContent = '未选择工程'; }
      loadProjects();
    };
    box.appendChild(node);
  }
  if (autoOpen) {
    const target = d.projects.find((p) => p.id === d.lastId) || d.projects[0];
    if (target && !state.id) openProject(target, true);
  }
}

/* ---------- 左栏：文件树（可折叠） ---------- */
function openKey(id) { return 'bw.tree.' + id; }
function openSet(id) { try { return new Set(JSON.parse(localStorage.getItem(openKey(id)) || '[]')); } catch { return new Set(); } }
function saveOpen(id, set) { try { localStorage.setItem(openKey(id), JSON.stringify([...set])); } catch {} }

function renderTree(nodes) {
  const box = $('#tree'); box.innerHTML = '';
  if (!state.id) { box.innerHTML = '<div class="empty">选一个工程</div>'; return; }
  if (!nodes || nodes.length === 0) { box.innerHTML = '<div class="empty">这个工程里没有可显示的文件</div>'; return; }
  const opened = openSet(state.id);
  const build = (list, container) => {
    for (const n of list) {
      if (n.type === 'dir') {
        const det = el('<details class="dir"' + (opened.has(n.path) ? ' open' : '') + '><summary><span class="car">▸</span>' + esc(n.name) + '</summary><div></div></details>');
        const inner = det.querySelector('div');
        build(n.children || [], inner);
        det.addEventListener('toggle', () => {
          const s = openSet(state.id);
          if (det.open) s.add(n.path); else s.delete(n.path);
          saveOpen(state.id, s);
        });
        container.appendChild(det);
      } else {
        const f = el('<div class="file' + (n.highlight ? ' hit' : '') + '" title="' + esc(n.path) + '">' + esc(n.name) + '</div>');
        container.appendChild(f);
      }
    }
  };
  build(nodes, box);
  const hits = countHits(nodes);
  $('#treeHint').textContent = hits ? hits + ' 个文件有关联问题' : '';
}
function countHits(nodes) {
  let n = 0;
  const walk = (list) => { for (const x of list) { if (x.type === 'dir') walk(x.children || []); else if (x.highlight) n += 1; } };
  walk(nodes || []);
  return n;
}

/* ---------- 对话 ---------- */
function addMsg(who, text) {
  const node = el('<div class="msg ' + who + '"><div class="who">' + (who === 'user' ? '你' : '板手') + '</div><div class="body">' + esc(text || '') + '</div></div>');
  $('#chat').appendChild(node);
  $('#chat').scrollTop = $('#chat').scrollHeight;
  return node.querySelector('.body');
}
function card(f) {
  const ai = f.ai ? '<div class="ai">模型仲裁：' + esc(f.ai.verdict) + (f.aiDowngradedFrom ? '（由 ' + f.aiDowngradedFrom + ' 降级）' : '') + ' · ' + esc(f.ai.reason) + '</div>' : '';
  return '<div class="card ' + f.severity + '">'
    + '<h4>' + esc(f.subject) + '<span class="sev ' + f.severity + '">' + (SEV[f.severity] || f.severity) + '</span><span class="tag">' + esc(f.checkId) + '</span></h4>'
    + '<div class="why">' + esc(f.reason) + '</div>'
    + '<div class="lbl">证据</div><pre>' + f.evidence.map((e) => esc(String(e.file).replace(/\\\\/g,'/')) + ':' + e.line + '  ' + esc(e.text)).join('\\n') + '</pre>'
    + (f.suggestion ? '<div class="lbl">下一步</div><div class="act">' + esc(f.suggestion) + '</div>' : '')
    + (f.possibleFalsePositive ? '<div class="lbl">可能的误报</div><div class="why">' + esc(f.possibleFalsePositive) + '</div>' : '')
    + ai + '</div>';
}
function renderFindings(findings) {
  const body = addMsg('ai', '');
  body.style.whiteSpace = 'normal';
  body.textContent = '';
  if (findings.length === 0) { body.textContent = '没有发现问题。'; return; }
  const errs = findings.filter((f) => f.severity === 'error').length;
  const warns = findings.filter((f) => f.severity === 'warn').length;
  body.appendChild(el('<p style="margin:0 0 2px">共 ' + findings.length + ' 条：必须修 ' + errs + ' 条，需要确认 ' + warns + ' 条。</p>'));
  for (const f of findings) body.appendChild(el(card(f)));
  $('#chat').scrollTop = $('#chat').scrollHeight;
}

async function openProject(p, silent) {
  state.id = p.id; state.history = []; state.findings = [];
  document.querySelectorAll('.proj').forEach((n) => n.classList.remove('on'));
  const all = [...document.querySelectorAll('.proj')];
  const idx = state.projects.findIndex((x) => x.id === p.id);
  if (all[idx]) all[idx].classList.add('on');
  $('#crumb').textContent = p.path;
  $('#chat').innerHTML = '';
  try {
    const d = await api('/api/projects/open', { id: p.id });
    renderTree(d.tree);
    await runCheck(silent ? '已打开 ' + p.name + '，开始检查…' : '检查这个工程');
  } catch (e) {
    toast(e.message);
  }
}

async function runCheck(label) {
  if (!state.id) return;
  addMsg('user', label || '检查这个工程');
  let d;
  try { d = await api('/api/check', { id: state.id }); }
  catch (e) { addMsg('ai', '检查失败：' + e.message); return; }
  state.findings = d.findings;
  if (d.tree) renderTree(d.tree);
  const head = addMsg('ai', '');
  head.style.whiteSpace = 'normal';
  head.innerHTML = '<p style="margin:0 0 6px">工程 <b>' + esc(d.project) + '</b>：'
    + d.pages.length + ' 页 · ' + d.totalComponents + ' 个器件实例 · ' + d.totalNets + ' 个网络<br>'
    + '判定 ' + d.summary.evaluated + ' 项，未判定 ' + d.summary.notEvaluated + ' 项。</p>';
  if (d.problems && d.problems.length) {
    head.appendChild(el('<div class="why">解析提示：' + d.problems.slice(0, 3).map((x) => esc(x.message)).join('；') + '</div>'));
  }
  if (state.findings.length) renderFindings(state.findings);
  else addMsg('ai', '没有发现问题。');
  state.history.push({ role: 'user', content: label || '检查这个工程' });
  state.history.push({ role: 'assistant', content: '检查完成，发现 ' + state.findings.length + ' 条问题。' });
}

async function ask(question) {
  if (!state.id || state.busy) return;
  state.busy = true; $('#send').disabled = true;
  addMsg('user', question);
  const body = addMsg('ai', '');
  body.classList.add('cursor');
  let text = '';
  try {
    const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: state.id, question, history: state.history }) });
    if (!res.ok) { body.textContent = '请求失败：' + res.status; return; }
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\\n\\n')) >= 0) {
        const raw = buf.slice(0, i); buf = buf.slice(i + 2);
        for (const line of raw.split('\\n')) {
          if (!line.startsWith('data:')) continue;
          let ev; try { ev = JSON.parse(line.slice(5).trim()); } catch { continue; }
          if (ev.type === 'delta') { text += ev.text; body.textContent = text; $('#chat').scrollTop = $('#chat').scrollHeight; }
          else if (ev.type === 'error') { text += '\\n[出错] ' + ev.text; body.textContent = text; }
        }
      }
    }
  } catch (e) { body.textContent = '连接中断：' + e.message; }
  finally {
    body.classList.remove('cursor'); state.busy = false; $('#send').disabled = false;
    state.history.push({ role: 'user', content: question });
    state.history.push({ role: 'assistant', content: text });
  }
}

async function runArbitrate() {
  if (!state.id || state.busy) return;
  state.busy = true;
  addMsg('user', '跑一遍误报仲裁');
  const body = addMsg('ai', '执行中…');
  body.classList.add('cursor');
  let text = '';
  try {
    const res = await fetch('/api/arbitrate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: state.id }) });
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
    let fresh = null;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\\n\\n')) >= 0) {
        const raw = buf.slice(0, i); buf = buf.slice(i + 2);
        for (const line of raw.split('\\n')) {
          if (!line.startsWith('data:')) continue;
          let ev; try { ev = JSON.parse(line.slice(5).trim()); } catch { continue; }
          if (ev.type === 'arbitrate_start') text += '· 仲裁中：' + ev.subject + '\\n';
          else if (ev.type === 'arbitrate_done') text += '· ' + ev.subject + ' → ' + ev.verdict + '（' + ev.reason + '）\\n';
          else if (ev.type === 'arbitrate_rejected') text += '· ' + ev.subject + ' → 输出不合法，保持原样\\n';
          else if (ev.type === 'done') {
            text += '\\n完成：送审 ' + ev.stats.tried + ' 条，降级 ' + ev.stats.downgraded + ' 条，缓存命中 ' + ev.stats.cached + ' 条，不合法 ' + ev.stats.rejected + ' 条。\\n';
            fresh = ev.findings;
          } else if (ev.type === 'error') text += '[出错] ' + ev.text;
          body.textContent = text; $('#chat').scrollTop = $('#chat').scrollHeight;
        }
      }
    }
    if (fresh) { state.findings = fresh; renderFindings(fresh); }
  } finally { body.classList.remove('cursor'); state.busy = false; }
}

/* ---------- 添加工程 ---------- */
async function browse(path) {
  try {
    const d = await api('/api/browse?path=' + encodeURIComponent(path || ''));
    state.browse = d;
    $('#browsePath').value = d.path;
    const box = $('#dirlist'); box.innerHTML = '';
    if (d.parent) {
      const up = el('<div class="dir">↑ 上一级</div>');
      up.onclick = () => browse(d.parent);
      box.appendChild(up);
    }
    if (d.isProject) {
      box.appendChild(el('<div class="dir" style="color:#8fe0b0">● 这个文件夹本身就是一个工程<span class="badge">含 .eprj3</span></div>'));
    }
    for (const x of d.dirs) {
      const row = el('<div class="dir">' + esc(x.name) + (x.isProject ? '<span class="badge">含 .eprj3</span>' : '') + '</div>');
      row.onclick = () => browse(x.path);
      box.appendChild(row);
    }
    if (d.dirs.length === 0 && !d.isProject) box.appendChild(el('<div class="dir" style="color:var(--fg3)">（这个文件夹里没有子目录）</div>'));
  } catch (e) { toast(e.message); }
}
function openModal() {
  $('#modal').classList.add('on');
  browse(state.browse ? state.browse.path : '');
}
function closeModal() { $('#modal').classList.remove('on'); }

async function addCurrent() {
  const path = ($('#browsePath').value || '').trim();
  if (!path) return;
  try {
    const d = await api('/api/projects/add', { path });
    toast('已添加 ' + d.project.name);
    closeModal();
    await loadProjects();
    const p = state.projects.find((x) => x.id === d.project.id) || d.project;
    openProject(p);
  } catch (e) { toast(e.message); }
}

/* ---------- 绑定 ---------- */
$('#send').onclick = () => { const q = $('#input').value.trim(); if (!q) return; $('#input').value = ''; ask(q); };
$('#input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#send').click(); } });
document.querySelectorAll('.chip[data-q]').forEach((c) => { c.onclick = () => ask(c.dataset.q); });
$('#arb').onclick = runArbitrate;
$('#addBtn').onclick = openModal;
$('#closeModal').onclick = closeModal;
$('#closeModal2').onclick = closeModal;
$('#goBtn').onclick = () => browse($('#browsePath').value.trim());
$('#browsePath').addEventListener('keydown', (e) => { if (e.key === 'Enter') browse($('#browsePath').value.trim()); });
$('#addCurrent').onclick = addCurrent;
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

(async () => {
  try {
    const env = await api('/api/env');
    $('#model').textContent = '模型：' + (env.model || '未配置');
    $('#env').innerHTML = '模型 ' + esc(env.model || '未配置') + '<br>' + env.checks.length + ' 条检查 · 根 ' + esc(env.root.split(/[\\\\/]/).slice(-1)[0]);
  } catch {}
  loadProjects(true);
})();
</script>
</body></html>`;
}
