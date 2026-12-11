// 界面：单文件 HTML，内联 CSS 与 JS，不引任何外部资源。
// 版式：左边是 VSCode 式的活动栏 + 面板，右边是唯一的输入框 + 往下流的分析结果。
export function renderApp({ version }) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>板手 BoardWrench</title>
<style>
:root{
  --bg:#0d0f13; --bg2:#15181f; --bg3:#1b1f28; --bg4:#222733; --line:#252a35;
  --fg:#e4e7ee; --fg2:#98a1b0; --fg3:#657084;
  --blue:#5b9dff; --err:#ff6b6b; --warn:#f5b544; --ok:#4ade80;
  --mono:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;
}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:13.5px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif;display:flex;overflow:hidden}

/* ============ 活动栏（最左窄条） ============ */
.activity{width:46px;flex:0 0 46px;background:#0a0c10;border-right:1px solid var(--line);display:flex;flex-direction:column;align-items:center;padding-top:6px;gap:2px}
.activity .act{width:46px;height:44px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:#5c667a;position:relative;border:none;background:none}
.activity .act:hover{color:#c3ccdb}
.activity .act.on{color:#e4e7ee}
.activity .act.on:before{content:"";position:absolute;left:0;top:9px;bottom:9px;width:2px;background:var(--blue);border-radius:0 2px 2px 0}
.activity .act svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.activity .act .tip{position:absolute;left:50px;top:11px;background:#222733;border:1px solid var(--line);color:var(--fg);font-size:12px;padding:3px 8px;border-radius:5px;white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .1s;z-index:5}
.activity .act:hover .tip{opacity:1}

/* ============ 侧面板 ============ */
.side{width:272px;flex:0 0 272px;background:var(--bg2);border-right:1px solid var(--line);display:flex;flex-direction:column;min-height:0}
.side-head{height:36px;display:flex;align-items:center;justify-content:space-between;padding:0 8px 0 14px;color:var(--fg3);font-size:11px;letter-spacing:.09em;text-transform:uppercase;flex:0 0 auto}
.side-head .tools{display:flex;gap:2px}
.side-head button{width:24px;height:24px;border:none;background:none;color:var(--fg3);cursor:pointer;border-radius:5px;font-size:13px;line-height:1}
.side-head button:hover{background:var(--bg3);color:var(--fg)}
.pane{flex:1;overflow:auto;min-height:0;padding-bottom:10px}
.pane[hidden]{display:none}

/* 侧栏：对话记录 / 工程 / 环境 */
.tree{font-family:var(--mono);font-size:12px;padding:0 6px}
.tree .row{display:flex;align-items:center;gap:5px;height:24px;padding-right:8px;border-radius:5px;cursor:pointer;white-space:nowrap;overflow:hidden;color:var(--fg2)}
.tree .row:hover{background:#232936}
.tree .row.dir{color:#c7cede}
.tree .row .car{width:12px;text-align:center;color:#6b7385;font-size:9px;transition:transform .12s;flex:0 0 12px}
.tree .row.open .car{transform:rotate(90deg)}
.tree .row .nm{overflow:hidden;text-overflow:ellipsis}
.tree .row.hit .nm{color:#ffcf87}
.tree .row .dot{margin-left:auto;width:6px;height:6px;border-radius:50%;background:var(--warn);flex:0 0 6px}
.tree .kids{margin-left:12px;border-left:1px solid #1f242e;padding-left:2px}
.tree .kids[hidden]{display:none}
.ico{width:15px;height:15px;flex:0 0 15px;border-radius:3px;display:flex;align-items:center;justify-content:center;font-size:9px;font-family:var(--mono);font-weight:600;color:#0d0f13}

/* 工程列表 */
.plist{padding:4px 6px}
.pitem{display:flex;align-items:center;gap:7px;padding:6px 8px;border-radius:6px;cursor:pointer;color:var(--fg2)}
.pitem:hover{background:#232936}
.pitem.on{background:#1e2839;color:#d6e4ff}
.pitem .txt{min-width:0;flex:1}
.pitem .n{font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pitem .m{font-size:10.5px;color:var(--fg3);font-family:var(--mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pitem .x{opacity:0;border:none;background:none;color:var(--fg3);cursor:pointer;font-size:14px;line-height:1;padding:0 3px}
.pitem:hover .x{opacity:1}
.pitem .x:hover{color:#ffb3b3}
.pitem.missing .n{color:#ff9b9b}

/* 环境面板 */
.kv{padding:6px 14px;font-size:12px;color:var(--fg2)}
.kv div{display:flex;gap:8px;padding:3px 0}
.kv b{color:var(--fg3);font-weight:400;min-width:64px;flex:0 0 auto}
.kv span{font-family:var(--mono);font-size:11.5px;word-break:break-all}
.checks{padding:4px 14px 10px;font-size:11.5px;color:var(--fg3);font-family:var(--mono);line-height:1.9}

/* ============ 主区 ============ */
main{flex:1;display:flex;flex-direction:column;min-width:0;background:var(--bg)}
.topbar{height:38px;flex:0 0 38px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:10px;padding:0 18px;font-size:12px;color:var(--fg3)}
.topbar .name{color:var(--fg);font-size:12.5px}
.topbar .pill{margin-left:auto;font-family:var(--mono);font-size:11px;border:1px solid var(--line);border-radius:999px;padding:2px 9px;color:var(--fg3)}

/* 唯一的输入区 */
.composer{flex:0 0 auto;padding:34px 24px 18px;border-bottom:1px solid var(--line);background:linear-gradient(180deg,#101319,#0d0f13)}
.composer .big{max-width:840px;margin:0 auto}
.composer h2{margin:0 0 4px;font-size:17px;font-weight:600;letter-spacing:.01em}
.composer.compact{padding:14px 24px 12px}
.composer.compact h2,.composer.compact .sub{display:none}
.composer.compact .recent{margin-top:8px}
.composer .sub{margin:0 0 14px;color:var(--fg3);font-size:12.5px}
.inrow{display:flex;gap:9px}
.inrow .field{flex:1;display:flex;align-items:center;gap:8px;background:#0a0c10;border:1px solid #2a3040;border-radius:9px;padding:0 12px;height:46px}
.inrow .field:focus-within{border-color:#3a4b6e;box-shadow:0 0 0 3px #17233a}
.inrow .field .pre{color:#4d566a;font-family:var(--mono);font-size:12px}
.inrow input{flex:1;background:none;border:none;outline:none;color:var(--fg);font:13px var(--mono);min-width:0}
.inrow input::placeholder{color:#4d566a}
.inrow button{border-radius:9px;font-size:13px;cursor:pointer;height:46px;padding:0 16px;border:1px solid #2a3040;background:#1b1f28;color:var(--fg2)}
.inrow button:hover{border-color:#3a4560;color:var(--fg)}
.inrow button.go{border-color:#2f4d80;background:#1b2c49;color:#cfe0ff;font-weight:600;padding:0 22px}
.inrow button.go:hover{background:#22365a}
.inrow button.go:disabled{opacity:.5;cursor:default}
.recent{margin-top:11px;display:flex;gap:7px;flex-wrap:wrap;align-items:center;color:var(--fg3);font-size:11.5px}
.recent .r{border:1px solid var(--line);border-radius:999px;padding:3px 10px;cursor:pointer;color:var(--fg2);font-family:var(--mono);font-size:11.5px;background:#141822}
.recent .r:hover{border-color:#3a4560;color:var(--fg)}

/* 结果区 */
.results{flex:1;overflow:auto;padding:20px 24px 80px;min-height:0}
.res{max-width:840px;margin:0 auto 26px;border:1px solid var(--line);border-radius:12px;background:var(--bg2);overflow:hidden}
.res>header{display:flex;align-items:center;gap:10px;padding:13px 16px;border-bottom:1px solid var(--line);background:#12151c;flex-wrap:wrap}
.res .rname{font-size:13.5px;font-weight:600}
.res .rmeta{color:var(--fg3);font-size:11.5px;font-family:var(--mono)}
.res .rtime{margin-left:auto;color:var(--fg3);font-size:11px;font-family:var(--mono)}
.badge{font-size:11px;border-radius:999px;padding:2px 9px;font-family:var(--mono)}
.badge.err{background:#3a1d1f;color:#ffb3b3} .badge.warn{background:#3a2f18;color:#ffd68a}
.badge.ok{background:#17301f;color:#9ff0bd} .badge.grey{background:#222733;color:#9aa3b2}
.res .body{padding:4px 16px 16px}
.summary{padding:12px 0 6px;color:var(--fg2)}
.summary b{color:var(--fg)}

.card{border:1px solid var(--line);border-left:3px solid var(--fg3);border-radius:9px;padding:12px 14px;margin:10px 0;background:#12151c}
.card.error{border-left-color:var(--err)} .card.warn{border-left-color:var(--warn)} .card.info{border-left-color:#8b93a7}
.card.flash{animation:flash 1.1s ease}
@keyframes flash{0%{box-shadow:0 0 0 0 #ffd08a00}30%{box-shadow:0 0 0 3px #ffd08a55}100%{box-shadow:0 0 0 0 #ffd08a00}}
.card h4{margin:0 0 5px;font-size:13.5px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.card .tag{font-family:var(--mono);font-size:10.5px;color:var(--fg3);border:1px solid var(--line);border-radius:4px;padding:0 5px}
.card .sev{font-size:10.5px;border-radius:4px;padding:0 6px}
.sev.error{background:#3a1d1f;color:#ffb3b3} .sev.warn{background:#3a2f18;color:#ffd68a} .sev.info{background:#222733;color:#a8b0c2}
.card .why{color:var(--fg2);font-size:13px;margin:3px 0 8px}
.card .lbl{color:var(--fg3);font-size:11px;margin:9px 0 3px;letter-spacing:.04em}
.card pre{margin:0;font-family:var(--mono);font-size:11.5px;color:#c7cede;background:#0a0c10;border:1px solid var(--line);border-radius:6px;padding:8px 10px;overflow:auto;white-space:pre-wrap}
.card .act{color:#cfe0ff;font-size:12.5px;line-height:1.65;word-break:break-word}
.card .ai{margin-top:9px;font-size:12px;color:#c9b6ff;border-top:1px dashed var(--line);padding-top:7px}

/* 输出文件 */
.outputs{margin-top:14px;border-top:1px solid var(--line);padding-top:12px}
.outputs .t{color:var(--fg3);font-size:11px;letter-spacing:.06em;margin-bottom:7px}
.frow{display:flex;align-items:center;gap:9px;padding:6px 9px;border-radius:7px;background:#0f1218;border:1px solid #1e2330;margin-bottom:6px}
.frow .tag2{font-family:var(--mono);font-size:9.5px;font-weight:700;width:34px;height:17px;display:flex;align-items:center;justify-content:center;border-radius:3px}
.frow .tag2.md{background:#1d2a44;color:#9dc0ff}
.frow .tag2.html{background:#2a2138;color:#d2b4ff}
.frow code{flex:1;font-family:var(--mono);font-size:11.5px;color:var(--fg2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:rtl;text-align:left}
.frow button{border:1px solid var(--line);background:none;color:var(--fg3);border-radius:5px;font-size:11.5px;padding:3px 9px;cursor:pointer}
.frow button:hover{color:var(--fg);border-color:#3a4560}

/* 追问 */
.follow{display:flex;gap:8px;margin-top:12px}
.follow input{flex:1;background:#0a0c10;border:1px solid #2a3040;border-radius:8px;color:var(--fg);font:12.5px inherit;padding:9px 11px;outline:none}
.follow input:focus{border-color:#3a4b6e}
.follow button{height:36px;padding:0 14px;border-radius:8px;border:1px solid #2a3040;background:#1b1f28;color:var(--fg2);font-size:12.5px;cursor:pointer;white-space:nowrap}
.follow button:hover{color:var(--fg);border-color:#3a4560}
.answer{margin-top:10px;font-size:13px;color:var(--fg2);white-space:pre-wrap;border-left:2px solid #2b3d63;padding-left:11px}
.answer.cursor:after{content:"▌";color:var(--blue);animation:blink 1s steps(1) infinite}
@keyframes blink{50%{opacity:0}}
.errline{color:#ffb3b3;font-size:12.5px;margin-top:8px}

/* 弹窗 */
.modal{position:fixed;inset:0;background:rgba(5,7,10,.7);display:none;align-items:center;justify-content:center;z-index:20}
.modal.on{display:flex}
.box{width:640px;max-width:93vw;max-height:82vh;background:var(--bg2);border:1px solid var(--line);border-radius:12px;display:flex;flex-direction:column;overflow:hidden}
.box h3{margin:0;padding:14px 18px;font-size:13.5px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center}
.box h3 .x{border:none;background:none;color:var(--fg3);font-size:18px;cursor:pointer;line-height:1}
.box .hint{padding:10px 18px 0;color:var(--fg3);font-size:12px}
.pathbar{display:flex;gap:8px;padding:10px 18px}
.pathbar input{flex:1;background:#0a0c10;border:1px solid var(--line);border-radius:7px;color:var(--fg);padding:8px 10px;font:12px var(--mono)}
.pathbar button{border:1px solid var(--line);background:var(--bg3);color:var(--fg2);border-radius:7px;padding:0 12px;cursor:pointer;font-size:12px}
.dirlist{flex:1;overflow:auto;padding:0 12px 8px;min-height:140px}
.drow{display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:6px;cursor:pointer;font:12.5px var(--mono);color:var(--fg2)}
.drow:hover{background:var(--bg3);color:var(--fg)}
.drow.sel{background:#1e2839;color:#d6e4ff;outline:1px solid #2f4d80}
.drow .bd{margin-left:auto;font-size:10px;color:#8fe0b0;border:1px solid #2c4a3a;border-radius:4px;padding:0 5px}
.drow .dk{margin-left:auto;font-size:10px;color:var(--fg3);border:1px solid var(--line);border-radius:4px;padding:0 5px;white-space:nowrap}
.drow .sz{color:var(--fg3);font-size:10.5px;margin-left:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:55%}
.drow.file{color:#c7cede}
.drow.unpick{cursor:default;opacity:.55}
.dsec{color:var(--fg3);font-size:10.5px;letter-spacing:.08em;padding:10px 10px 4px;text-transform:uppercase}
.dsel{color:#9ff0bd;font-size:11.5px;padding:6px 10px;font-family:var(--mono);word-break:break-all}
.dsel b{font-weight:600}
.dico{width:14px;display:inline-block;text-align:center;color:#8fa4c8}
.box .foot{display:flex;gap:8px;justify-content:flex-end;padding:12px 18px;border-top:1px solid var(--line)}
.box .foot button{border-radius:7px;padding:8px 16px;font-size:12.5px;cursor:pointer;border:1px solid var(--line);background:var(--bg3);color:var(--fg2)}
.box .foot .ok{border-color:#2f4d80;background:#1b2c49;color:#cfe0ff}
.toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#2a1d1d;border:1px solid #4a2b2b;color:#ffc9c9;padding:9px 16px;border-radius:8px;font-size:12.5px;opacity:0;transition:opacity .2s;z-index:30;pointer-events:none}
.toast.on{opacity:1}
/* Agent 轨迹 */
.agentbox{border:1px solid #2a3346;border-left:3px solid var(--blue);border-radius:9px;padding:12px 14px;margin:10px 0;background:#111722}
.agentbox .sum{color:var(--fg);font-size:13px;line-height:1.7;white-space:pre-wrap}
.agentbox .lbl2{color:var(--fg3);font-size:11px;margin:10px 0 4px;letter-spacing:.04em}
.agentbox ol,.agentbox ul{margin:0;padding-left:18px;color:var(--fg2);font-size:12.5px;line-height:1.75}
.agentbox li{margin:2px 0}
.agentbox.skip{border-left-color:var(--warn);color:var(--warn)}
.trail{font-family:var(--mono);font-size:11.5px;color:var(--fg2);line-height:1.95;white-space:pre-wrap}
.trail .dim{color:var(--fg3)}
.trail .ok{color:#9ff0bd}
.trail .bad{color:#ffb3b3}

/* 对话记录 */
.histtools{display:flex;gap:6px;padding:8px 10px;border-bottom:1px solid var(--line)}
.hsearch{flex:1;background:#0a0c10;border:1px solid var(--line);border-radius:6px;color:var(--fg);font:11.5px var(--mono);padding:5px 8px;outline:none}
.hsearch:focus{border-color:#3a4b6e}
.hlist{padding:2px 6px 12px}
.hgroup{color:var(--fg3);font-size:10px;letter-spacing:.08em;padding:10px 8px 4px;text-transform:uppercase}
.hitem{padding:8px 9px;border-radius:7px;cursor:pointer;border:1px solid transparent}
.hitem:hover{background:#232936}
.hitem.on{background:#1e2839;border-color:#2f4d80}
.hitem .ht{display:flex;gap:6px;align-items:center}
.hitem .hn{font-size:12.5px;color:var(--fg);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
.hitem .hm{font-size:10.5px;color:var(--fg3);font-family:var(--mono);margin-top:3px;display:flex;gap:6px;flex-wrap:wrap}
.hitem .hs{font-size:11px;color:var(--fg2);margin-top:4px;line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.hitem .hx{opacity:0;border:none;background:none;color:var(--fg3);cursor:pointer;font-size:13px;line-height:1;padding:0 3px}
.hitem:hover .hx{opacity:1}
.hitem .hx:hover{color:#ffb3b3}
.hbadge{font-size:9.5px;border-radius:4px;padding:1px 5px;font-family:var(--mono);white-space:nowrap}
.hbadge.agent{background:#1b2c49;color:#9dc0ff}
.hbadge.base{background:#222733;color:#a8b0c2}
.hbadge.empty{background:#3a1d1f;color:#ffb3b3}
.hbadge.err{background:#3a1d1f;color:#ffb3b3}
.hbadge.warn{background:#3a2f18;color:#ffd68a}
.answer.q{color:#9dc0ff}

/* 模型设置 */
.modelbox{padding:6px 14px 12px;font-size:12px;color:var(--fg2)}
.modelbox .mrow{display:flex;align-items:center;gap:6px;padding:3px 0}
.modelbox label{width:62px;color:var(--fg3);flex:0 0 auto;font-size:11px}
.modelbox select,.modelbox input{flex:1;min-width:0;background:#0a0c10;border:1px solid var(--line);border-radius:5px;color:var(--fg);font:11.5px var(--mono);padding:4px 6px;outline:none}
.modelbox select:focus,.modelbox input:focus{border-color:#3a4b6e}
.modelbox .mbtns{display:flex;gap:6px;margin-top:7px}
.modelbox .mbtns button{flex:1;border:1px solid var(--line);background:var(--bg3);color:var(--fg2);border-radius:5px;padding:5px 8px;cursor:pointer;font-size:11.5px}
.modelbox .mbtns button:hover{color:var(--fg);border-color:#3a4560}
.modelbox .mbtns button.primary{border-color:#2f4d80;background:#1b2c49;color:#cfe0ff}
.modelnote{color:var(--fg3);font-size:10.5px;margin-top:6px;line-height:1.6;word-break:break-all}
.modelnote.ok{color:#9ff0bd}
.modelnote.bad{color:#ffb3b3}

::-webkit-scrollbar{width:10px;height:10px}
::-webkit-scrollbar-thumb{background:#262c38;border-radius:6px;border:2px solid transparent;background-clip:content-box}
::-webkit-scrollbar-thumb:hover{background:#333b4a;background-clip:content-box}
</style></head>
<body>

<div class="activity">
  <button class="act on" data-panel="history" title="对话记录">
    <svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-8 8H7l-4 3V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z"/><path d="M8 11h8M8 15h5"/></svg>
    <span class="tip">对话记录</span>
  </button>
  <button class="act" data-panel="projects" title="工程">
    <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v16"/></svg>
    <span class="tip">工程</span>
  </button>
  <button class="act" data-panel="info" title="环境">
    <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.6v.6"/></svg>
    <span class="tip">环境与检查项</span>
  </button>
</div>

<aside class="side">
  <div class="side-head" id="sideHead"><span id="sideTitle">对话记录</span>
    <span class="tools" id="sideTools"></span>
  </div>
  <div class="pane" id="paneHistory">
    <div class="histtools"><input class="hsearch" id="histSearch" placeholder="搜索工程或结论…" spellcheck="false"></div>
    <div class="hlist" id="history"></div>
  </div>
  <div class="pane" id="paneProjects" hidden>
    <div class="plist" id="projects"></div>
  </div>
  <div class="pane" id="paneInfo" hidden>
    <div class="kv" id="infoKv"></div>
    <div class="side-head" style="height:28px"><span>模型</span></div>
    <div class="modelbox">
      <div class="mrow"><label>服务</label><select id="provSel"></select></div>
      <div class="mrow"><label>模型</label><select id="modelSel"></select></div>
      <div class="mrow"><label>API Key</label><input id="keyInput" type="password" spellcheck="false" autocomplete="off" placeholder="输入 API Key"></div>
      <div class="mrow"><label>Base URL</label><input id="baseInput" spellcheck="false" placeholder="留空用默认地址"></div>
      <div class="mbtns"><button class="primary" id="saveModel">保存</button><button id="testModel">测试连接</button><button id="clearKey" title="删除已保存的 Key">清除</button></div>
      <div class="modelnote" id="modelNote"></div>
    </div>
    <div class="side-head" style="height:28px"><span>检查项</span></div>
    <div class="checks" id="checks"></div>
  </div>
</aside>

<main>
  <div class="topbar">
    <span class="name">板手 BoardWrench</span>
    <span id="crumb">把工程放进来，它告诉你哪几处会翻车</span>
    <span class="pill" id="modelPill">模型：—</span>
  </div>

  <div class="composer">
    <div class="big">
      <h2>选一个工程或文件，点「分析」开始</h2>
      <p class="sub">支持 <code style="font-family:var(--mono)">.eprj3</code> 工程文件夹，也可以直接选 <code style="font-family:var(--mono)">.eprj2</code> / <code style="font-family:var(--mono)">.eprj3</code> / <code style="font-family:var(--mono)">.net</code> 文件；「浏览…」能访问整台电脑。不需要装客户端。</p>
      <div class="inrow">
        <div class="field"><span class="pre">&gt;</span><input id="pathInput" spellcheck="false" placeholder="D:\\Design\\myboard.eprj3 文件夹，或 D:\\...\\board.eprj2 / .net 文件"></div>
        <button id="browseBtn">浏览…</button>
        <button class="go" id="runBtn">分析</button>
      </div>
      <div class="recent" id="recent"></div>
    </div>
  </div>

  <div class="results" id="results"></div>
</main>

<div class="modal" id="modal">
  <div class="box">
    <h3>选择工程 / 文件<button class="x" id="closeModal">×</button></h3>
    <div class="hint">可以访问整台电脑。选工程文件夹，或直接选 <b>.eprj2</b> / <b>.eprj3</b> / <b>.net</b> 文件；盘符与常用位置在下面。</div>
    <div class="pathbar"><input id="browsePath" spellcheck="false" placeholder="输入路径，或点「此电脑」"><button id="thisPc">此电脑</button><button id="goBtn">跳转</button></div>
    <div class="dirlist" id="dirlist"></div>
    <div class="foot">
      <button id="addCurrent" class="ok">用这个文件夹</button>
      <button id="closeModal2">取消</button>
    </div>
  </div>
</div>
<div class="toast" id="toast"></div>

<script>
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));
const SEV = { error:'必须修', warn:'需要确认', info:'提示' };
const ICONS = {
  '.esch2': ['页','#7db4ff'], '.esym': ['符','#c09bff'], '.efoo': ['封','#f0b27a'],
  '.edev': ['器','#6fd8c8'], '.epcb2':['板','#7ddc9b'], '.ecfg':['配','#9aa3b2'],
  '.eprj3': ['工','#e4e7ee'], '.eprj2': ['工','#c8b6ff'], '.eprj': ['工','#c8b6ff'],
  '.epro2': ['包','#8fa4c8'], '.net':['网','#f5c26b'], '.eblob':['图','#a0aec0'],
};
const state = { projects: [], id: null, panel: 'history', busy: false, results: 0, browse: null, conversations: [], conversationId: null, providers: [], modelSettings: null };

function el(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600); }
async function api(path, body) {
  const opt = body === undefined ? {} : { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body) };
  const res = await fetch(path, opt);
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || ('HTTP ' + res.status));
  return d;
}
function iconFor(name) {
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : '';
  const [ch, color] = ICONS[ext] || ['·', '#4d566a'];
  return '<span class="ico" style="background:' + color + '">' + ch + '</span>';
}

/* ---------- 侧面板切换 ---------- */
const HEAD = {
  history: ['对话记录', '<button id="newChat" title="新分析">＋</button><button id="clearHist" title="清空记录">⌫</button>'],
  projects: ['工程', '<button id="addProj" title="添加工程">＋</button>'],
  info: ['环境', ''],
};
function setPanel(name) {
  state.panel = name;
  document.querySelectorAll('.act').forEach((b) => b.classList.toggle('on', b.dataset.panel === name));
  for (const k of ['history','projects','info']) $('#pane' + k[0].toUpperCase() + k.slice(1)).hidden = k !== name;
  const [title, tools] = HEAD[name];
  $('#sideTitle').textContent = title;
  $('#sideTools').innerHTML = tools;
  const n = $('#newChat'); if (n) n.onclick = newChat;
  const c = $('#clearHist'); if (c) c.onclick = clearHistory;
  const a = $('#addProj'); if (a) a.onclick = openModal;
  try { localStorage.setItem('bw.panel', name); } catch {}
}

/* ---------- 对话记录 ---------- */
async function loadConversations() {
  try {
    const d = await api('/api/conversations');
    state.conversations = d.conversations || [];
    renderHistory();
  } catch {}
}

function histDay(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '更早';
  const today = new Date();
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(d, today)) return '今天';
  const y = new Date(today); y.setDate(y.getDate() - 1);
  if (same(d, y)) return '昨天';
  return d.toLocaleDateString();
}

function renderHistory() {
  const box = $('#history');
  if (!box) return;
  const q = ($('#histSearch')?.value || '').trim().toLowerCase();
  const list = state.conversations.filter((c) => !q || (c.project + ' ' + c.summary + ' ' + (c.path || '')).toLowerCase().includes(q));
  box.innerHTML = '';
  if (!list.length) {
    box.appendChild(el('<div class="kv" style="color:var(--fg3)">' + (q ? '没有匹配的记录' : '还没有分析记录。选工程，点「分析」。') + '</div>'));
    return;
  }
  let day = null;
  for (const c of list) {
    const d = histDay(c.createdAt);
    if (d !== day) {
      day = d;
      box.appendChild(el('<div class="hgroup">' + esc(d) + '</div>'));
    }
    const mode = c.mode === 'agent' ? '<span class="hbadge agent">Agent</span>' : c.mode === 'empty' ? '<span class="hbadge empty">未解析</span>' : '<span class="hbadge base">基线</span>';
    const count = c.errors ? '<span class="hbadge err">' + c.errors + ' 必须修</span>' : c.warns ? '<span class="hbadge warn">' + c.warns + ' 需确认</span>' : '';
    const time = new Date(c.createdAt).toLocaleTimeString().slice(0, 5);
    const row = el('<div class="hitem' + (c.id === state.conversationId ? ' on' : '') + '" title="' + esc(c.path || '') + '">'
      + '<div class="ht">' + mode + '<span class="hn">' + esc(c.project) + '</span>'
      + '<button class="hx" title="删除这条记录">×</button></div>'
      + '<div class="hm"><span>' + time + '</span><span>' + (c.pages || 0) + ' 页 · ' + (c.findings || 0) + ' 条</span>' + count + '</div>'
      + '<div class="hs">' + esc(c.summary || '') + '</div></div>');
    row.onclick = (e) => { if (e.target.classList.contains('hx')) return; openConversation(c.id); };
    row.querySelector('.hx').onclick = async (e) => {
      e.stopPropagation();
      if (!confirm('删除这条分析记录？（不影响磁盘上的报告）')) return;
      try {
        const r = await api('/api/conversations/remove', { id: c.id });
        state.conversations = r.conversations || [];
        if (state.conversationId === c.id) state.conversationId = null;
        renderHistory();
      } catch (err) { toast(err.message); }
    };
    box.appendChild(row);
  }
}

async function openConversation(id) {
  try {
    const d = await api('/api/conversations/get?id=' + encodeURIComponent(id));
    const c = d.conversation;
    state.conversationId = c.id;
    state.id = c.path || c.id;
    if (c.path) $('#pathInput').value = c.path;
    $('#results').innerHTML = '';
    $('#crumb').textContent = c.project;
    document.querySelectorAll('.pitem').forEach((x) => x.classList.toggle('on', x.dataset.id === state.id));
    renderResult(c, c.path || c.id);
    renderHistory();
  } catch (e) { toast(e.message); }
}

function newChat() {
  state.conversationId = null;
  $('#results').innerHTML = '';
  $('#crumb').textContent = '选一个工程或文件，点「分析」开始';
  $('#pathInput').focus();
  renderHistory();
}

async function clearHistory() {
  if (!state.conversations.length) return;
  if (!confirm('清空全部对话记录？（不影响磁盘上的报告）')) return;
  try {
    await api('/api/conversations/clear', {});
    state.conversations = [];
    state.conversationId = null;
    renderHistory();
  } catch (e) { toast(e.message); }
}

/* ---------- 模型设置 ---------- */
function providerDef(id) {
  return (state.providers || []).find((p) => p.id === id) || null;
}

function fillModelOptions(providerId, current) {
  const def = providerDef(providerId);
  const sel = $('#modelSel');
  sel.innerHTML = '';
  if (!def) return;
  for (const m of def.models) {
    const o = document.createElement('option');
    o.value = m.id;
    o.textContent = m.label;
    sel.appendChild(o);
  }
  if (current && !def.models.some((m) => m.id === current)) {
    const o = document.createElement('option');
    o.value = current;
    o.textContent = '当前：' + current;
    sel.appendChild(o);
  }
  sel.value = current || def.models[0]?.id || '';
}

function modelNote(text, cls) {
  const box = $('#modelNote');
  if (!box) return;
  box.textContent = text;
  box.className = 'modelnote' + (cls ? ' ' + cls : '');
}

function renderModelForm() {
  const provSel = $('#provSel');
  if (!provSel) return;
  const settings = state.modelSettings || {};
  const providers = state.providers || [];
  provSel.innerHTML = '';
  for (const p of providers) {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = p.label;
    provSel.appendChild(o);
  }
  if (!providers.length) {
    modelNote('没有可用模型服务');
    return;
  }
  const provider = settings.provider && providers.some((p) => p.id === settings.provider) ? settings.provider : providers[0].id;
  provSel.value = provider;
  const def = providerDef(provider);
  const same = settings.provider === provider;
  fillModelOptions(provider, same ? settings.model : def.models[0]?.id);
  $('#keyInput').value = '';
  $('#keyInput').placeholder = same && settings.hasKey ? '已保存 ' + settings.keyHint + '，留空不改' : '输入 ' + def.label + ' 的 API Key';
  $('#baseInput').value = same ? settings.baseUrl || '' : '';
  $('#baseInput').placeholder = def.baseUrl;
  const note = same && settings.hasKey
    ? '已保存 Key：' + settings.keyHint
    : '未保存 Key（' + def.keyEnv + ' 也可）';
  modelNote(note + (state.env?.model ? ' · 当前生效：' + state.env.model : ''));
}

async function loadEnv() {
  try {
    const env = await api('/api/env');
    state.env = env;
    state.providers = env.providers || [];
    state.modelSettings = env.settings || null;
    $('#modelPill').textContent = '模型：' + (env.model || '未配置');
    $('#infoKv').innerHTML = [
      ['版本', env.version],
      ['模型', env.model || '未配置（只能跑检查，不能追问）'],
      ['服务', env.settings?.providerLabel ? env.settings.providerLabel + ' / ' + env.settings.model : env.providerSource || '—'],
      ['Key', env.settings?.hasKey ? env.settings.keyHint : env.configured ? '来自环境变量 / pi 配置' : '未保存'],
      ['工程根', env.root],
      ['登记表', env.home + '/projects.json'],
      ['覆盖', env.coverage ? env.coverage.implemented + '/' + env.coverage.total + ' 条检查已实现' : '—'],
      ['隐私', env.privacy || '不调用模型'],
    ].map(([k, v]) => '<div><b>' + k + '</b><span>' + esc(v) + '</span></div>').join('');
    $('#checks').innerHTML = env.checks.map((c) => c.id + '  ' + c.title).join('<br>')
      + (env.unimplemented && env.unimplemented.length
        ? '<div style="margin-top:8px;color:var(--fg3)">未实现（沉默不代表没问题）：</div>'
          + env.unimplemented.map((c) => c.id + '  ' + c.title).join('<br>')
        : '');
    renderModelForm();
  } catch (e) {
    modelNote('读取环境失败：' + e.message, 'bad');
  }
}

async function saveModelSettings() {
  const provider = $('#provSel').value;
  const model = $('#modelSel').value;
  if (!provider || !model) { modelNote('先选服务与模型', 'bad'); return; }
  const body = { provider, model, baseUrl: $('#baseInput').value.trim() };
  const key = $('#keyInput').value.trim();
  if (key) body.apiKey = key;
  try {
    await api('/api/settings', body);
    $('#keyInput').value = '';
    await loadEnv();
    modelNote('已保存：' + model + (key ? '（Key 已更新）' : ''), 'ok');
    toast('模型设置已保存');
  } catch (e) {
    modelNote('保存失败：' + e.message, 'bad');
  }
}

async function testModelConnection() {
  const provider = $('#provSel').value;
  const model = $('#modelSel').value;
  if (!provider) { modelNote('先选服务', 'bad'); return; }
  const body = { provider, model, baseUrl: $('#baseInput').value.trim() };
  const key = $('#keyInput').value.trim();
  if (key) body.apiKey = key;
  const btn = $('#testModel');
  btn.disabled = true;
  modelNote('测试中…');
  try {
    const r = await api('/api/models/test', body);
    if (r.ok) {
      modelNote('连接成功 · ' + provider + ' · ' + (r.models?.length ? r.models.length + ' 个模型可见' : '服务可达'), 'ok');
    } else {
      modelNote('连接失败：' + (r.error || '未知错误'), 'bad');
    }
  } catch (e) {
    modelNote('连接失败：' + e.message, 'bad');
  } finally {
    btn.disabled = false;
  }
}

async function clearSavedKey() {
  const provider = $('#provSel').value;
  const model = $('#modelSel').value;
  if (!provider) return;
  if (!confirm('清除已保存的 API Key？')) return;
  try {
    await api('/api/settings', { provider, model, clearKey: true });
    await loadEnv();
    modelNote('已清除 Key', 'ok');
  } catch (e) {
    modelNote('清除失败：' + e.message, 'bad');
  }
}

/* ---------- 工程列表 ---------- */
async function loadProjects() {
  const d = await api('/api/projects');
  state.projects = d.projects;
  const box = $('#projects'); box.innerHTML = '';
  if (!d.projects.length) box.appendChild(el('<div class="kv" style="color:var(--fg3)">还没有工程。点上面 ＋ 添加。</div>'));
  for (const p of d.projects) {
    const row = el('<div class="pitem' + (p.id === state.id ? ' on' : '') + (p.exists ? '' : ' missing') + '" data-id="' + esc(p.id) + '" title="' + esc(p.path) + '">'
      + iconFor('x.eprj3')
      + '<span class="txt"><span class="n">' + esc(p.name) + '</span><span class="m">' + esc(p.parent) + ' · ' + p.pages + ' 页' + (p.source === 'scanned' ? ' · 扫描' : '') + (p.exists ? '' : ' · 目录不见了') + '</span></span>'
      + (p.source === 'added' ? '<button class="x" title="从列表移除">×</button>' : '') + '</div>');
    row.onclick = (e) => { if (e.target.classList.contains('x')) return; selectProject(p.id); };
    const x = row.querySelector('.x');
    if (x) x.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm('从列表移除「' + p.name + '」？（不动磁盘文件）')) return;
      await api('/api/projects/remove', { id: p.id }); loadProjects();
    };
    box.appendChild(row);
  }
  renderRecent();
}

function renderRecent() {
  const box = $('#recent');
  const list = state.projects.slice(0, 5);
  box.innerHTML = list.length ? '<span>最近：</span>' : '';
  for (const p of list) {
    const r = el('<span class="r">' + esc(p.name) + '</span>');
    r.onclick = () => selectProject(p.id);
    box.appendChild(r);
  }
}

function selectProject(id) {
  const p = state.projects.find((x) => x.id === id);
  if (!p) return;
  state.id = id;
  state.conversationId = null;
  $('#pathInput').value = p.path;
  $('#results').innerHTML = '';
  $('#crumb').textContent = '已选择 ' + p.name + ' · 点「分析」开始';
  document.querySelectorAll('.pitem').forEach((x) => x.classList.toggle('on', x.dataset.id === id));
  renderHistory();
}

async function selectPath(path) {
  try {
    const d = await api('/api/projects/add', { path });
    state.id = d.project.id;
    state.conversationId = null;
    $('#pathInput').value = d.project.path;
    $('#results').innerHTML = '';
    $('#crumb').textContent = '已添加 ' + d.project.name + ' · 点「分析」开始';
    await loadProjects();
    renderHistory();
    closeModal();
    toast('已添加，点「分析」开始');
    $('#runBtn').focus();
  } catch (e) {
    toast(e.message);
  }
}

async function selectInput() {
  const raw = $('#pathInput').value.trim();
  if (!raw) { toast('先选工程或文件'); return; }
  await selectPath(raw);
}

/* ---------- 分析 ---------- */
async function run(idOrPath) {
  if (state.busy) return;
  let id = idOrPath;
  if (!id) {
    const raw = $('#pathInput').value.trim();
    if (!raw) { toast('先填工程文件夹路径'); return; }
    try {
      const d = await api('/api/projects/add', { path: raw });
      id = d.project.id;
    } catch (e) { toast(e.message); return; }
  } else {
    $('#pathInput').value = id;
  }

  state.busy = true; $('#runBtn').disabled = true;
  $('#results').innerHTML = '';
  state.conversationId = null;
  try {
    const d = await runAgentStream(id);
    state.id = id;
    state.conversationId = d.conversationId || null;
    ensureProjectInList(id, d.project);
    $('#crumb').textContent = d.project;
    await loadProjects();
    await loadConversations();
    renderResult(d, d.path || id);
    try { localStorage.setItem('bw.last', id); } catch {}
  } catch (e) {
    renderError(e.message);
  } finally {
    state.busy = false; $('#runBtn').disabled = false;
  }
}

/* ---------- Agent 流式分析 ---------- */
async function runAgentStream(id) {
  const res = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || ('HTTP ' + res.status));
  }
  const node = el('<section class="res"><header><span class="rname">Agent 正在分析…</span>'
    + '<span class="rmeta">读工程 → 调用工具 → 取证 → 下结论</span><span class="rtime"></span></header>'
    + '<div class="body"><div class="trail"></div></div></section>');
  node.querySelector('.rtime').textContent = new Date().toTimeString().slice(0, 5);
  const results = $('#results');
  results.appendChild(node);
  document.querySelector('.composer').classList.add('compact');
  node.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const trail = node.querySelector('.trail');
  const add = (text, cls) => {
    const line = document.createElement('div');
    if (cls) line.className = cls;
    line.textContent = text;
    trail.appendChild(line);
    node.scrollIntoView({ block: 'end', behavior: 'smooth' });
  };

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let done = null;
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\\n\\n')) >= 0) {
      const raw = buf.slice(0, i); buf = buf.slice(i + 2);
      for (const line of raw.split('\\n')) {
        if (!line.startsWith('data:')) continue;
        let ev; try { ev = JSON.parse(line.slice(5).trim()); } catch { continue; }
        if (ev.type === 'baseline') {
          node.querySelector('.rname').textContent = ev.data.project;
          node.querySelector('.rmeta').textContent = ev.data.pages.length + ' 页 · ' + ev.data.totalComponents + ' 器件 · ' + ev.data.totalNets + ' 网络';
          add('工具基线：' + ev.data.findings.length + ' 条问题 · ' + ev.data.coverage.evaluated + ' 项有结论 · ' + ev.data.coverage.notEvaluated + ' 项未判定', 'dim');
        } else if (ev.type === 'client_export_start') {
          add('客户端导出：' + (ev.source || '') + '（documents 为空，使用客户端重建画布）…', 'dim');
        } else if (ev.type === 'client_export_done') {
          add('已导出 ' + ev.pages + ' 页' + (ev.bom ? ' + BOM' : '') + ' → ' + (ev.outDir || ''), 'ok');
        } else if (ev.type === 'client_export_cached') {
          add('客户端导出缓存命中：' + ev.pages + ' 页', 'dim');
        } else if (ev.type === 'agent_start') {
          add('Agent 启动（' + ev.provider + '），最多 ' + ev.maxSteps + ' 步', 'dim');
        } else if (ev.type === 'agent_step') {
          const args = ev.args && Object.keys(ev.args).length ? ' ' + JSON.stringify(ev.args) : '';
          add('[' + ev.step + '] ' + ev.tool + args);
        } else if (ev.type === 'agent_tool') {
          add('    ' + (ev.ok ? '→' : '×') + ' ' + (ev.note || ''), ev.ok ? 'ok' : 'bad');
        } else if (ev.type === 'agent_final') {
          add('✓ 结论 ' + ev.findings + ' 条，丢弃无证据结论 ' + ev.rejected + ' 条', 'ok');
        } else if (ev.type === 'agent_error') {
          add('× ' + ev.reason, 'bad');
        } else if (ev.type === 'agent_skipped') {
          add('! ' + ev.reason, 'bad');
        } else if (ev.type === 'done') {
          done = ev.data;
        }
      }
    }
  }
  if (!done) throw new Error('分析连接中断，没有收到结果');
  node.remove();
  return done;
}

function ensureProjectInList(id, name) {
  if (!state.projects.some((p) => p.id === id)) {
    state.projects.unshift({ id, name, parent:'', pages:0, source:'added', exists:true });
  }
}

function renderResult(d, id) {
  state.results += 1;
  const errs = d.findings.filter((f) => f.severity === 'error').length;
  const warns = d.findings.filter((f) => f.severity === 'warn').length;
  const empty = !d.pages || d.pages.length === 0;
  const time = new Date(d.createdAt || Date.now()).toTimeString().slice(0, 5);

  const pages = d.pages.map((p) => p.label || '').filter(Boolean);
  const cov = d.coverage || { evaluated: d.summary.evaluated, notEvaluated: d.summary.notEvaluated };
  const node = el('<section class="res">'
    + '<header><span class="rname">' + esc(d.project) + '</span>'
    + '<span class="rmeta" title="' + esc(pages.join(' / ')) + '">' + d.pages.length + ' 页 · ' + d.totalComponents + ' 器件 · ' + d.totalNets + ' 网络</span>'
    + (empty ? '<span class="badge err">未解析到设计数据</span>' : '')
    + (!empty && errs ? '<span class="badge err">' + errs + ' 必须修</span>' : '')
    + (!empty && warns ? '<span class="badge warn">' + warns + ' 需确认</span>' : '')
    + (!empty && d.agent && d.agent.findings.length ? '<span class="badge grey">Agent 结论 ' + d.agent.findings.length + ' 条</span>' : '')
    + (!empty && !errs && !warns && cov.notEvaluated > 0 ? '<span class="badge grey">有未判定项，待补数据</span>' : '')
    + (!empty && !errs && !warns && !cov.notEvaluated && !(d.agent && d.agent.findings.length) ? '<span class="badge ok">没有发现问题</span>' : '')
    + '<span class="rtime">' + time + '</span></header>'
    + '<div class="body">'
    + (d.clientExport ? '<div class="summary dim">网表由客户端导出：' + esc(d.clientExport.source || '') + '（' + d.clientExport.pages + ' 页' + (d.clientExport.bom ? ' + BOM' : '') + '）' + (d.clientExport.cached ? ' · 缓存' : '') + '</div>' : '')
    + (empty
        ? '<div class="agentbox skip"><b>没有解析到任何原理图页</b>，所以不是「没有问题」。<br>'
          + esc((d.skipped || []).map((x) => x.reason).filter(Boolean).join('；') || d.agentReason || '这个文件里没有可读取的设计数据。')
          + '<br>可以：① 确认工程是否已完整下载/保存；② 用嘉立创EDA客户端打开后另存为 .eprj3；③ 导出 Protel2 网表后直接分析 .net。</div>'
        : '')
    + '<div class="summary">判定 <b>' + cov.evaluated + '</b> 项，未判定 <b>' + cov.notEvaluated + '</b> 项。'
    + (cov.notEvaluated > 0 ? '<span style="color:var(--warn)">未判定是缺数据，不等于通过。</span>' : '')
    + (d.bomPage ? '　BOM 已配到 <b>' + esc(d.bomPage) + '</b>' : (d.autoBoms && d.autoBoms.length ? '　发现 BOM 但未匹配到本页' : '　未找到 BOM，CH-01/CH-03 无法判定'))
    + (d.problems && d.problems.length ? '　解析提示：' + esc(d.problems.slice(0,2).map((x)=>x.message).join('；')) : '')
    + '</div><div class="cards"></div><div class="outputs"></div>'
    + '<div class="follow"><input placeholder="追问这个工程，例如：哪个最该先修？CN2 该怎么改？"><button class="ask">问</button><button class="arb">误报仲裁</button></div>'
    + '<div class="answers"></div></div></section>');
  node.dataset.slug = d.reports ? d.reports.slug : '';
  node.dataset.conversation = d.id || d.conversationId || '';
  if (d.id || d.conversationId) state.conversationId = d.id || d.conversationId;
  if (empty) {
    const follow = node.querySelector('.follow');
    if (follow) follow.style.display = 'none';
    const cards0 = node.querySelector('.cards');
    if (cards0) cards0.style.display = 'none';
  }

  // Agent 结论（报告的主内容），工具基线卡片在下面
  if (d.agent) {
    const a = d.agent;
    const box = el('<div class="agentbox">'
      + '<div class="sum">' + esc(a.summary) + '</div>'
      + '<div class="lbl2">做了什么 · ' + a.steps.length + ' 步 / 工具 ' + a.toolCalls + ' 次 · 丢弃无证据 ' + a.rejected.length + ' 条 · token ' + (a.tokens ? a.tokens.total : 0) + '</div>'
      + '<ol>' + a.steps.map((st) => '<li><code>' + esc(st.tool) + '</code>'
          + (st.args && Object.keys(st.args).length ? ' ' + esc(JSON.stringify(st.args)) : '')
          + ' → ' + esc(st.note || (st.ok ? '' : '失败')) + '</li>').join('') + '</ol>'
      + (a.unknowns && a.unknowns.length ? '<div class="lbl2">还不能确定</div><ul>' + a.unknowns.map((u) => '<li>' + esc(u) + '</li>').join('') + '</ul>' : '')
      + (a.nextSteps && a.nextSteps.length ? '<div class="lbl2">建议顺序</div><ol>' + a.nextSteps.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ol>' : '')
      + (a.rejected && a.rejected.length ? '<div class="lbl2">被丢弃的模型结论（证据落不到真实行）</div><ul>' + a.rejected.slice(0, 6).map((r) => '<li>' + esc(r.subject) + '：' + esc(r.reason) + '</li>').join('') + '</ul>' : '')
      + '</div>');
    node.querySelector('.body').insertBefore(box, node.querySelector('.cards'));
  } else if (d.agentReason) {
    const box = el('<div class="agentbox skip"><b>没有跑 Agent</b>：' + esc(d.agentReason) + '<br>下面是确定性工具基线，不等于 Agent 分析。</div>');
    node.querySelector('.body').insertBefore(box, node.querySelector('.cards'));
  }

  // 卡片
  const cards = node.querySelector('.cards');
  if (d.findings.length === 0) {
    cards.appendChild(el('<div class="summary" style="color:var(--fg3)">这一轮没有发现问题。注意「未判定」项是缺数据，不等于通过。</div>'));
  }
  for (const f of d.findings) cards.appendChild(el(cardHtml(f)));

  // 输出文件
  const out = node.querySelector('.outputs');
  const renderOutputs = (reports) => {
    if (!reports) {
      out.innerHTML = '<div class="t">输出文件</div><div class="errline">报告没能写到磁盘（检查一下 <code>--home</code> 目录权限）。</div>';
      return;
    }
    node.dataset.slug = reports.slug || '';
    out.innerHTML = '<div class="t">输出文件</div>' + frow('MD', reports.md) + frow('HTML', reports.html);
    out.querySelectorAll('button[data-open]').forEach((b) => {
      // 优先按历史记录里的报告文件取；服务重启后也能打开当时那份。
      const file = b.dataset.open === 'md' ? reports.md : reports.html;
      const target = file
        ? '/api/report?file=' + encodeURIComponent(file)
        : '/api/report?id=' + encodeURIComponent(id) + '&format=' + b.dataset.open;
      b.onclick = () => window.open(target, '_blank');
    });
    out.querySelectorAll('button[data-copy]').forEach((b) => {
      b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('路径已复制'); } catch { toast('复制失败，手动选一下'); } };
    });
  };
  renderOutputs(d.reports);

  // 追问
  const input = node.querySelector('.follow input');
  const answers = node.querySelector('.answers');
  for (const m of d.messages || []) {
    const box = el('<div class="answer' + (m.role === 'user' ? ' q' : '') + '"></div>');
    box.textContent = (m.role === 'user' ? '问：' : '') + String(m.content ?? '');
    answers.appendChild(box);
  }
  const ask = async (q, quiet) => {
    if (!q) return;
    if (!quiet) input.value = '';
    const box = el('<div class="answer cursor"></div>');
    answers.appendChild(box);
    let text = '';
    try {
      const res = await fetch('/api/chat', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ id: d.path || id, question: q, conversationId: state.conversationId }) });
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
            if (ev.type === 'delta') { text += ev.text; box.textContent = text; }
            else if (ev.type === 'error') { text += '\\n[出错] ' + ev.text; box.textContent = text; }
          }
        }
      }
    } catch (e) { box.textContent = '连接中断：' + e.message; }
    finally { box.classList.remove('cursor'); loadConversations(); }
  };
  node.querySelector('.ask').onclick = () => ask(input.value.trim());
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ask(input.value.trim()); });
  node.querySelector('.arb').onclick = async (e) => {
    const btn = e.target; btn.disabled = true; btn.textContent = '仲裁中…';
    const box = el('<div class="answer"></div>'); answers.appendChild(box);
    let text = '';
    try {
      const res = await fetch('/api/arbitrate', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ id: d.path || id, conversationId: state.conversationId }) });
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
            if (ev.type === 'arbitrate_start') text += '· ' + ev.subject + '：仲裁中\\n';
            else if (ev.type === 'arbitrate_done') text += '· ' + ev.subject + ' → ' + ev.verdict + '（' + ev.reason + '）\\n';
            else if (ev.type === 'arbitrate_rejected') text += '· ' + ev.subject + ' → 输出不合法，保持原样\\n';
            else if (ev.type === 'done') { text += '完成：送审 ' + ev.stats.tried + ' 条，降级 ' + ev.stats.downgraded + ' 条，缓存 ' + ev.stats.cached + ' 条。\\n'; if (ev.findings) { cards.innerHTML = ''; for (const f of ev.findings) cards.appendChild(el(cardHtml(f))); } if (ev.reports) renderOutputs(ev.reports); }
            else if (ev.type === 'error') text += '[出错] ' + ev.text;
            box.textContent = text;
          }
        }
      }
    } finally { btn.disabled = false; btn.textContent = '误报仲裁'; loadConversations(); }
  };

  const results = $('#results');
  results.appendChild(node);
  document.querySelector('.composer').classList.add('compact');
  node.scrollIntoView({ block:'start', behavior:'smooth' });
}

function frow(tag, path) {
  return '<div class="frow"><span class="tag2 ' + tag.toLowerCase() + '">' + tag + '</span>'
    + '<code title="' + esc(path) + '">' + esc(path) + '</code>'
    + '<button data-open="' + tag.toLowerCase() + '">打开</button>'
    + '<button data-copy="' + esc(path) + '">复制路径</button></div>';
}

function cardHtml(f) {
  const ai = f.ai ? '<div class="ai">模型仲裁：' + esc(f.ai.verdict) + (f.aiDowngradedFrom ? '（由 ' + f.aiDowngradedFrom + ' 降级）' : '') + ' · ' + esc(f.ai.reason) + '</div>' : '';
  const file = f.evidence?.[0]?.file ?? '';
  return '<div class="card ' + f.severity + '" data-file="' + esc(file) + '">'
    + '<h4>' + esc(f.subject) + '<span class="sev ' + f.severity + '">' + (SEV[f.severity] || f.severity) + '</span><span class="tag">' + esc(f.checkId) + (f.origin === 'agent' ? ' · AGENT' : '') + '</span></h4>'
    + '<div class="why">' + esc(f.reason) + '</div>'
    + '<div class="lbl">证据</div><pre>' + f.evidence.map((e) => esc(String(e.file).replace(/\\\\/g,'/')) + (e.line ? ':' + e.line : '') + '  ' + esc(e.text)).join('\\n') + '</pre>'
    + (f.suggestion ? '<div class="lbl">下一步</div><div class="act">' + esc(f.suggestion) + '</div>' : '')
    + (f.possibleFalsePositive ? '<div class="lbl">可能的误报</div><div class="why">' + esc(f.possibleFalsePositive) + '</div>' : '')
    + ai + '</div>';
}

function renderError(msg) {
  $('#results').appendChild(el('<section class="res"><div class="body"><div class="errline">' + esc(msg) + '</div></div></section>'));
}

/* ---------- 目录浏览 ---------- */
async function browse(path, selectPath) {
  try {
    const d = await api('/api/browse?path=' + encodeURIComponent(path || ''));
    state.browse = { data: d, selected: d.selected || selectPath || null };
    try { localStorage.setItem('bw.browse', d.path || ''); } catch {}
    renderBrowser();
  } catch (e) { toast(e.message); }
}

function renderBrowser() {
  const d = state.browse?.data;
  if (!d) return;
  $('#browsePath').value = d.path || '此电脑';
  const box = $('#dirlist');
  box.innerHTML = '';
  if (state.browse.selected) {
    box.appendChild(el('<div class="dsel" id="browseSel">已选择：<b>' + esc(state.browse.selected) + '</b></div>'));
  }
  if (d.roots && d.roots.length) {
    box.appendChild(el('<div class="dsec">此电脑</div>'));
    for (const r of d.roots) {
      const row = el('<div class="drow"><span class="dico">▣</span>' + esc(r.name) + '</div>');
      row.onclick = () => browse(r.path);
      box.appendChild(row);
    }
  }
  if (d.shortcuts && d.shortcuts.length) {
    box.appendChild(el('<div class="dsec">快速位置</div>'));
    for (const s of d.shortcuts) {
      const row = el('<div class="drow"><span class="dico">◆</span>' + esc(s.name) + '<span class="sz">' + esc(s.path) + '</span></div>');
      row.onclick = () => browse(s.path);
      box.appendChild(row);
    }
  }
  if (d.parent) {
    const up = el('<div class="drow"><span class="dico">↑</span>上一级<span class="sz">' + esc(d.parent) + '</span></div>');
    up.onclick = () => browse(d.parent);
    box.appendChild(up);
  }
  if (d.isProject && d.path) {
    const row = el('<div class="drow"><span class="dico">●</span>这个文件夹本身是工程<span class="bd">可直接用</span></div>');
    row.onclick = () => selectBrowse(d.path, row, true);
    row.ondblclick = () => { selectBrowse(d.path, row, true); useCurrent(); };
    box.appendChild(row);
  }
  for (const x of d.dirs) {
    const row = el('<div class="drow"><span class="dico">▸</span>' + esc(x.name) + (x.isProject ? '<span class="bd">工程</span>' : '') + '</div>');
    row.onclick = () => browse(x.path);
    box.appendChild(row);
  }
  for (const f of d.files || []) {
    const badge = f.selectable ? '<span class="bd">' + esc(f.label || '可分析') + '</span>' : (f.label ? '<span class="dk">' + esc(f.label) + '</span>' : '');
    const size = f.size >= 1024 ? (f.size / 1024 / 1024 >= 1 ? (f.size / 1024 / 1024).toFixed(1) + 'M' : Math.round(f.size / 1024) + 'K') : f.size + 'B';
    const row = el('<div class="drow file' + (f.selectable ? '' : ' unpick') + '" title="' + esc(f.path) + '">'
      + iconFor(f.name) + esc(f.name) + '<span class="sz">' + size + '</span>' + badge + '</div>');
    if (f.selectable) {
      row.onclick = () => selectBrowse(f.path, row, false);
      row.ondblclick = () => { selectBrowse(f.path, row, false); useCurrent(); };
    } else {
      row.onclick = () => toast('这个文件不能直接分析；支持 .eprj3 / .eprj2 / .eprj / .net');
    }
    box.appendChild(row);
  }
  if (!d.dirs.length && !(d.files || []).length && !d.isProject) {
    box.appendChild(el('<div class="drow unpick">（这个位置没有子目录或可分析文件）</div>'));
  }
  if (d.truncated) box.appendChild(el('<div class="drow unpick">（文件太多，只列了前 4000 项；可以继续输入路径跳转）</div>'));
  updateBrowseFoot();
}

function selectBrowse(path, row, isDir = false) {
  if (!state.browse) return;
  state.browse.selected = path;
  state.browse.selectedIsDir = isDir;
  for (const r of document.querySelectorAll('#dirlist .drow.sel')) r.classList.remove('sel');
  if (row) row.classList.add('sel');
  let line = $('#browseSel');
  if (!line) {
    line = el('<div class="dsel" id="browseSel"></div>');
    $('#dirlist').prepend(line);
  }
  line.innerHTML = '已选择：<b>' + esc(path) + '</b>';
  updateBrowseFoot();
}

function updateBrowseFoot() {
  const btn = $('#addCurrent');
  if (!btn) return;
  const sel = state.browse?.selected;
  if (!sel) { btn.textContent = '用这个文件夹'; return; }
  if (state.browse.selectedIsDir) { btn.textContent = '用这个文件夹'; return; }
  btn.textContent = /\.eprj3$/i.test(sel) ? '用这个工程' : '用这个文件';
}

function browseChoice() {
  return state.browse?.selected || state.browse?.data?.path || '';
}

function useCurrent() {
  const p = browseChoice();
  if (!p) { toast('先选一个工程文件夹或文件'); return; }
  selectPath(p);
}

function openModal() {
  $('#modal').classList.add('on');
  let last = '';
  try { last = localStorage.getItem('bw.browse') || ''; } catch {}
  browse($('#pathInput').value.trim() || last || '');
}
function closeModal() { $('#modal').classList.remove('on'); }

/* ---------- 绑定 ---------- */
$('#runBtn').onclick = () => run();
$('#pathInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') selectInput(); });
$('#browseBtn').onclick = openModal;
$('#closeModal').onclick = closeModal;
$('#closeModal2').onclick = closeModal;
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
$('#goBtn').onclick = () => {
  const v = $('#browsePath').value.trim();
  browse(v === '此电脑' ? '' : v);
};
$('#browsePath').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const v = $('#browsePath').value.trim();
    browse(v === '此电脑' ? '' : v);
  }
});
$('#thisPc').onclick = () => browse('');
$('#addCurrent').onclick = useCurrent;
$('#histSearch')?.addEventListener('input', renderHistory);
$('#provSel')?.addEventListener('change', () => {
  const id = $('#provSel').value;
  const def = providerDef(id);
  const settings = state.modelSettings || {};
  const same = settings.provider === id;
  fillModelOptions(id, same ? settings.model : def?.models?.[0]?.id);
  $('#baseInput').value = same ? settings.baseUrl || '' : '';
  $('#baseInput').placeholder = def?.baseUrl || '';
  $('#keyInput').value = '';
  $('#keyInput').placeholder = same && settings.hasKey ? '已保存 ' + settings.keyHint + '，留空不改' : '输入 ' + (def?.label || id) + ' 的 API Key';
  modelNote(same && settings.hasKey ? '已保存 Key：' + settings.keyHint : '换服务后需要重新填 Key（' + (def?.keyEnv || '') + '）');
});
$('#saveModel')?.addEventListener('click', saveModelSettings);
$('#testModel')?.addEventListener('click', testModelConnection);
$('#clearKey')?.addEventListener('click', clearSavedKey);
$('#modelPill')?.addEventListener('click', () => setPanel('info'));
document.querySelectorAll('.act').forEach((b) => (b.onclick = () => setPanel(b.dataset.panel)));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

(async () => {
  let panel = 'history';
  try { panel = localStorage.getItem('bw.panel') || 'history'; } catch {}
  if (!HEAD[panel]) panel = 'history';
  setPanel(panel);
  await loadEnv();
  await loadProjects();
  await loadConversations();
  let last = null;
  try { last = localStorage.getItem('bw.last'); } catch {}
  const target = state.projects.find((p) => p.id === last) || state.projects[0];
  if (target) {
    state.id = target.id;
    $('#pathInput').value = target.path;
    $('#crumb').textContent = '已选择 ' + target.name + ' · 点「分析」开始';
    document.querySelectorAll('.pitem').forEach((x) => x.classList.toggle('on', x.dataset.id === target.id));
    // 方便截图与演示：带 ?auto=1 打开时自动跑一遍
    if (new URLSearchParams(location.search).get('auto') === '1') run(target.id);
  }
})();
</script>
</body></html>`;
}
