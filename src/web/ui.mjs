// 界面：单文件 HTML，内联 CSS 与 JS，不引任何外部资源。
// 左边文件栏，右边对话区，底部输入框。
export function renderApp({ version }) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>板手 BoardWrench</title>
<style>
:root{
  --bg:#0f1115; --bg2:#151821; --bg3:#1b1f2a; --line:#272c38;
  --fg:#e6e8ee; --fg2:#9aa3b2; --fg3:#6b7385;
  --accent:#5b9dff; --err:#ff6b6b; --warn:#f5b544; --ok:#4ade80; --info:#8b93a7;
  --mono:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;
}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif;display:flex;overflow:hidden}
aside{width:268px;flex:0 0 268px;border-right:1px solid var(--line);background:var(--bg2);display:flex;flex-direction:column;min-height:0}
.brand{padding:14px 16px 12px;border-bottom:1px solid var(--line)}
.brand h1{margin:0;font-size:15px;letter-spacing:.01em}
.brand .sub{color:var(--fg3);font-size:11.5px;font-family:var(--mono);margin-top:2px}
.sec{padding:10px 10px 4px;color:var(--fg3);font-size:11px;letter-spacing:.08em;text-transform:uppercase}
.list{overflow:auto;min-height:0}
.project{padding:7px 12px;border-radius:6px;margin:2px 8px;cursor:pointer;color:var(--fg2);font-size:13px;display:flex;justify-content:space-between;gap:8px}
.project:hover{background:var(--bg3);color:var(--fg)}
.project.on{background:#1d2740;color:#cfe0ff;box-shadow:inset 0 0 0 1px #2b3d63}
.project .m{color:var(--fg3);font-family:var(--mono);font-size:11px}
.tree{overflow:auto;min-height:0;padding:2px 6px 12px;font-family:var(--mono);font-size:12px}
.tree .dir{color:var(--fg3);padding:3px 8px}
.tree .file{color:var(--fg2);padding:3px 8px 3px 20px;border-radius:5px;cursor:default;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tree .file:hover{background:var(--bg3);color:var(--fg)}
.tree .file.hit{color:#ffd08a}
aside footer{margin-top:auto;padding:10px 14px;border-top:1px solid var(--line);color:var(--fg3);font-size:11.5px;font-family:var(--mono);line-height:1.7}
main{flex:1;display:flex;flex-direction:column;min-width:0}
.top{height:44px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:12px;padding:0 16px;color:var(--fg2);font-size:12.5px}
.top .pill{font-family:var(--mono);font-size:11px;border:1px solid var(--line);border-radius:999px;padding:2px 9px;color:var(--fg3)}
.chat{flex:1;overflow:auto;padding:22px 24px 8px;min-height:0}
.msg{max-width:820px;margin:0 0 18px}
.msg .who{font-size:11.5px;color:var(--fg3);font-family:var(--mono);margin-bottom:5px;letter-spacing:.04em}
.msg.user .body{background:#1c2537;border:1px solid #26324a;border-radius:10px;padding:10px 14px;display:inline-block;max-width:100%}
.msg.ai .body{color:var(--fg)}
.msg.ai .body p{margin:0 0 10px}
.msg.ai .body code{font-family:var(--mono);background:#11151d;border:1px solid var(--line);border-radius:4px;padding:1px 5px;font-size:12.5px}
.msg .body{white-space:pre-wrap;word-break:break-word}
.card{border:1px solid var(--line);border-left:3px solid var(--fg3);border-radius:8px;padding:12px 14px;margin:10px 0;background:var(--bg2)}
.card.error{border-left-color:var(--err)} .card.warn{border-left-color:var(--warn)}
.card.info{border-left-color:var(--info)} .card.done{border-left-color:var(--ok)}
.card h4{margin:0 0 4px;font-size:13.5px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.card .tag{font-family:var(--mono);font-size:10.5px;color:var(--fg3);border:1px solid var(--line);border-radius:4px;padding:0 5px}
.card .sev{font-size:10.5px;border-radius:4px;padding:0 6px}
.sev.error{background:#3a1d1f;color:#ffb3b3} .sev.warn{background:#3a2f18;color:#ffd68a}
.sev.info{background:#222734;color:#a8b0c2}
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
button{height:52px;padding:0 20px;border-radius:8px;border:1px solid #2b3d63;background:#1d2740;color:#cfe0ff;font-size:13.5px;cursor:pointer}
button:disabled{opacity:.45;cursor:default}
.cursor:after{content:"▌";color:var(--accent);animation:blink 1s steps(1) infinite}
@keyframes blink{50%{opacity:0}}
.empty{color:var(--fg3);text-align:center;margin-top:12vh;font-size:13px;line-height:2}
.empty b{color:var(--fg2);display:block;font-size:15px;margin-bottom:6px}
</style></head>
<body>
<aside>
  <div class="brand"><h1>板手 BoardWrench</h1><div class="sub">v${version} · 电路板评审</div></div>
  <div class="sec">工程</div>
  <div class="list" id="projects"></div>
  <div class="sec">文件</div>
  <div class="tree" id="tree"></div>
  <footer id="env">加载中…</footer>
</aside>
<main>
  <div class="top"><span id="crumb">未选择工程</span><span class="pill" id="model">模型：—</span></div>
  <div class="chat" id="chat">
    <div class="empty"><b>选一个工程开始</b>左边点工程 → 自动跑一遍检查<br>然后可以直接问：这条为什么算问题？下一步改哪里？</div>
  </div>
  <div class="composer">
    <div class="chips">
      <span class="chip" data-q="检查这个工程">检查这个工程</span>
      <span class="chip" data-q="这些问题里哪个最该先修？">哪个最该先修</span>
      <span class="chip" data-q="逐条说明依据和下一步动作">逐条说明</span>
      <span class="chip" id="arb">跑一遍误报仲裁</span>
    </div>
    <div class="row">
      <textarea id="input" placeholder="问点什么，例如：CN2 为什么算问题？TXD 这根线该连到哪？"></textarea>
      <button id="send">发送</button>
    </div>
  </div>
</main>
<script>
const $ = (s) => document.querySelector(s);
const state = { project: null, history: [], findings: [], busy: false };

const SEV = { error: '必须修', warn: '需要确认', info: '提示' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));

function el(html) { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; }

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
  if (findings.length === 0) { body.textContent = '没有发现问题。'; return; }
  body.textContent = '';
  body.appendChild(el('<p style="margin:0 0 2px">共 ' + findings.length + ' 条：必须修 ' + findings.filter(f=>f.severity==='error').length + ' 条，需要确认 ' + findings.filter(f=>f.severity==='warn').length + ' 条。</p>'));
  for (const f of findings) body.appendChild(el(card(f)));
  $('#chat').scrollTop = $('#chat').scrollHeight;
}

async function loadEnv() {
  const r = await fetch('/api/env'); const d = await r.json();
  $('#model').textContent = '模型：' + (d.model || '未配置');
  $('#env').innerHTML = '模型 ' + esc(d.model || '未配置') + '<br>已实现检查 ' + d.checks.length + ' 条';
}

async function loadProjects() {
  const d = await (await fetch('/api/projects')).json();
  const box = $('#projects'); box.innerHTML = '';
  for (const p of d.projects) {
    const node = el('<div class="project" data-path="' + esc(p.path) + '"><span>' + esc(p.name) + '</span><span class="m">' + p.pages + ' 页</span></div>');
    node.onclick = () => selectProject(p);
    box.appendChild(node);
  }
}

async function selectProject(p) {
  state.project = p.path; state.history = []; state.findings = [];
  document.querySelectorAll('.project').forEach((n) => n.classList.toggle('on', n.dataset.path === p.path));
  $('#crumb').textContent = p.path;
  $('#chat').innerHTML = '';
  const d = await (await fetch('/api/project?path=' + encodeURIComponent(p.path))).json();
  renderTree(d.tree);
  await runCheck('已加载 ' + p.name + '，开始检查…');
}

function renderTree(tree) {
  const box = $('#tree'); box.innerHTML = '';
  for (const node of tree) {
    if (node.type === 'dir') {
      box.appendChild(el('<div class="dir">' + esc(node.name) + '/</div>'));
    } else {
      box.appendChild(el('<div class="file' + (node.highlight ? ' hit' : '') + '" title="' + esc(node.path) + '">' + esc(node.name) + '</div>'));
    }
  }
}

async function runCheck(label) {
  if (!state.project) return;
  addMsg('user', label || '检查这个工程');
  const d = await (await fetch('/api/check', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ path: state.project }) })).json();
  if (d.error) { addMsg('ai', '检查失败：' + d.error); return; }
  state.findings = d.findings;
  state.lastResult = d;
  const head = addMsg('ai', '');
  head.style.whiteSpace = 'normal';
  head.innerHTML = '<p style="margin:0 0 6px">工程 <code>' + esc(d.project) + '</code>：'
    + d.pages.length + ' 页 · ' + d.totalComponents + ' 个器件实例 · ' + d.totalNets + ' 个网络<br>'
    + '判定 ' + d.summary.evaluated + ' 项，未判定 ' + d.summary.notEvaluated + ' 项。</p>';
  if (d.problems && d.problems.length) {
    head.appendChild(el('<div class="why">解析提示：' + d.problems.slice(0,3).map(x=>esc(x.message)).join('；') + '</div>'));
  }
  if (state.findings.length) renderFindings(state.findings);
  else { const b = addMsg('ai', '没有发现问题。'); }
  state.history.push({ role: 'user', content: label || '检查这个工程' });
  state.history.push({ role: 'assistant', content: '检查完成，发现 ' + state.findings.length + ' 条问题。' });
}

async function ask(question) {
  if (!state.project || state.busy) return;
  state.busy = true; $('#send').disabled = true;
  addMsg('user', question);
  const body = addMsg('ai', '');
  body.classList.add('cursor');
  let text = '';
  try {
    const res = await fetch('/api/chat', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ path: state.project, question, history: state.history }) });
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
  } catch (e) {
    body.textContent = '连接中断：' + e.message;
  } finally {
    body.classList.remove('cursor'); state.busy = false; $('#send').disabled = false;
    state.history.push({ role: 'user', content: question });
    state.history.push({ role: 'assistant', content: text });
  }
}

async function runArbitrate() {
  if (!state.project || state.busy) return;
  state.busy = true;
  addMsg('user', '跑一遍误报仲裁');
  const body = addMsg('ai', '执行中…');
  body.classList.add('cursor');
  let text = '';
  try {
    const res = await fetch('/api/arbitrate', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ path: state.project }) });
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
          if (ev.type === 'arbitrate_start') text += '· 仲裁中：' + ev.subject + '\\n';
          else if (ev.type === 'arbitrate_done') text += '· ' + ev.subject + ' → ' + ev.verdict + '（' + ev.reason + '）\\n';
          else if (ev.type === 'arbitrate_rejected') text += '· ' + ev.subject + ' → 输出不合法，保持原样\\n';
          else if (ev.type === 'done') text += '\\n完成：' + ev.stats.tried + ' 条送审，' + ev.stats.downgraded + ' 条降级为提示，' + ev.stats.rejected + ' 条输出不合法。\\n';
          else if (ev.type === 'error') text += '[出错] ' + ev.text;
          body.textContent = text; $('#chat').scrollTop = $('#chat').scrollHeight;
        }
      }
    }
    if (state.findings.length) renderFindings(state.findings);
  } finally {
    body.classList.remove('cursor'); state.busy = false;
  }
}

$('#send').onclick = () => { const q = $('#input').value.trim(); if (!q) return; $('#input').value = ''; ask(q); };
$('#input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#send').click(); } });
document.querySelectorAll('.chip[data-q]').forEach((c) => { c.onclick = () => ask(c.dataset.q); });
$('#arb').onclick = runArbitrate;

loadEnv(); loadProjects();
</script>
</body></html>`;
}
