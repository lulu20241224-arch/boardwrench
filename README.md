# 板手 BoardWrench

![CI](https://github.com/lulu20241224-arch/boardwrench/actions/workflows/ci.yml/badge.svg)

> 把嘉立创EDA工程交给 Agent：模型自己调用工具取证、下结论；代码只放行「证据能落到真实文件与行号」的结论。

## 屏 1 · 它做什么

```
输入  .eprj3 工程文件夹 / 装着 .eprj2 的目录 / 导出的 Protel2 网表
      BOM 可选（工程目录里有就自动发现）

流程  确定性工具基线  →  Agent 自己决定查什么  →  调用工具取证
      （网络 / 器件 / 读文件行 / 跑检查）
      →  模型给结论  →  代码校验证据  →  REPORT.md + REPORT.html

输出  每条结论带位号、文件 + 行号、判据、下一步；拿不到证据的结论会被丢弃并计数
```

**当前状态：v0.9.5。已实现 **8/13** 条工具；Agent 循环、证据闸门、工具轨迹、无模型降级都已跑通。

两条入口：

| 命令 | 谁在分析 | 需要模型 | 用途 |
|---|---|---|---|
| `analyze --project <工程>` | **Agent**：模型调用工具取证后下结论 | 是 | 主入口；报告以 Agent 结论为主 |
| `check --project <工程>` | 确定性基线，不推理 | 否 | CI、离线、给 Agent 当工具底座 |

**没有模型时不假装。** `analyze` 仍会输出工具基线，但明确写「Agent 未完成」，退出码 2。

**有些 `.eprj2` 的 documents 是空的**（只有历史快照，常见于云端工程/另存文件）。直接读库只能得到 0 页；这时选单个文件会自动调用本机 `lceda-pro`：
复制到临时目录 → `open --headless` → 逐页 `openDocument + waitForAllDocsConsistent` → 导出 Protel2 网表 + BOM → 用同一套检查分析。
导出缓存在 `out/exports/<名字>-<hash>/`（Web 在 `.boardwrench/exports/`），带 `provenance.json`；`--no-client` 可关闭。
**解析不到图页时报告会明确写「没有解析到任何原理图页」，不会显示成「没有发现问题」。**

### 它和「跑一遍固定规则」不一样

确定性检查只能回答「规则命中了吗」。Agent 会自己决定看哪里、把两个版本放在一起比、解释这意味着什么。真实工程上的一次运行：

```
模型：deepseek-v4.1-flash · 4 步 · 工具 4 次 · 丢弃无证据结论 0 条 · token 11,406

summary  programmer v1/P1 是未接线的早期版本：CN2 排针完全悬空、TXD/RXD 只连到
         CH340C 一侧；而同一工程里 v2/P1 才是接好线的完整版本，BOM 与出图却绑在 v1。
         真正会让人打样翻车的是「用 v1 出板」，不是这三个网络本身。

做了什么  1. query_component CN2   → 两页各一个
          2. query_net TXD         → v1 只有 U1-2 一个引脚
          3. query_net RXD         → 同上
          4. query_component U1    → 引脚表与 TXD/RXD 对得上

还不能确定  v2 是否有独立 BOM；CH340C 的 V3 去耦未验证；PCB 是否有对应焊盘未取证
下一步      先定版（BOM 切到 v2 或补齐 v1 的 CN2）→ 重跑 CH-11 → 再核对电源与封装
```

其中一条工具告警被 Agent 复核后**升级**了严重度：工具报「TXD 只连 1 个引脚（需要确认）」，Agent 查到 v2 同网络两侧都连着，判定 v1 是断线而非特殊写法，升级为「必须修」。另一条 Agent 新结论「BOM/出图指向未完成版本」不在任何固定规则里。

### 四个闸门（这是「不是套壳」的实现方式）

| 闸门 | 做什么 |
|---|---|
| 工具白名单 | Agent 只能调 6 个只读工具：概览 / 跑检查 / 查网络 / 查器件 / 搜索 / 读文件行。没有 shell，没有写工程 |
| 证据校验 | 每条结论必须给 `{file,line}`。代码打开文件核对：文件在工程内、行号不越界、该行非空；否则整条丢弃并记入「被丢弃的模型结论」 |
| 合并规则 | 工具基线**永不删除**；Agent 同检查同证据只能标「复核」，可以升级严重度，不能降级（降级只属于误报仲裁） |
| 预算 | 最多 7 步 / 7 次工具调用；用尽后强制要一次 `final`；连续 3 次非 JSON 就停，不烧钱 |

每条检查的结论在报告里有五态：**通过 / 部分未判定 / 未判定 / 不适用 / 有问题**。未判定是缺数据，不显示成通过；没实现的 CH-02/04/05/10/12 会在报告、`--json`、界面里单独列出。

本项目参加 `#嘉立创EDA CLI API AI硬件开发工具生态热身赛`，AI Agent 赛道，个人参赛，Apache-2.0。

## 屏 2 · 工具能查什么

13 条，全部列在 [`docs/checks.md`](docs/checks.md)。**8 条已实现为 Agent 的工具**（下表 ✅），其余标 `todo`，报告会明确列出没跑的。

| ID | 检查 |
|---|---|
| CH-00 | 网表自洽（位号重复、引用不存在的位号、进 BOM 无型号） ✅ |
| CH-01 | BOM 与原理图位号不一致 ✅ |
| CH-02 | DNP 标记冲突（BOM / 原理图 / 实装三处） |
| CH-03 | 位号属性不一致 ✅ |
| CH-04 | 封装焊盘数与符号引脚数不等 |
| CH-05 | 固件 pinmap 与网表不一致 |
| CH-06 | 电源树断链（有负载无源 / 有源无负载） ✅ |
| CH-07 | 耐压降额不足 1.5× ✅ |
| CH-08 | 地址与片选冲突 ✅ |
| CH-09 | I2C 上拉缺失或越界 ✅ |
| CH-10 | 晶振负载电容与手册不符 |
| CH-11 | 悬空网络与单引脚连接 ✅ |
| CH-12 | 坐标文件与 PCB 位号不一致 |

**做减法原则：** 宁可 8 条不报错，也不上线 12 条半准。拿不到手册参数的检查输出 `UNKNOWN`，不猜。Agent 也不能假装查过未实现的检查——提示词与报告都会列出它们。

## 屏 3 · 怎么用

```bash
# 主入口：Agent 分析（需要模型；零配置读本机 ~/.pi/agent）
node bin/boardwrench.mjs analyze --project <目录或文件> [--steps 7] [--bom <BOM>] [--client|--no-client] [--out <目录>]

# 只要确定性基线：不出网、不花 token
node bin/boardwrench.mjs check   --project <目录或文件> [--bom <BOM>] [--client|--no-client] [--out <目录>] [--json]

# 环境自检：Node / node:sqlite / 模型 / 已实现检查 / 下一步
node bin/boardwrench.mjs doctor

# 网表模式（不需要工程目录）
node bin/boardwrench.mjs check samples/real-01/netlist/page_programmer-v1.net
```

退出码：`0` 通过 / `1` 发现问题 / `2` 数据不足或 Agent 未完成 / `3` 环境错误。

`analyze` 没有模型时：

```text
未配置模型（环境变量 / ~/.pi/agent 都没有可用 provider）：只输出确定性工具基线。
Agent 未完成：未配置模型
  下面是确定性工具基线，不等于 Agent 分析。
→ out/REPORT.html
```

### 演示

```bash
npm test            # 172 项，不联网、不花 token
npm run smoke       # 23 项演示链，其中包括用假模型跑通完整 Agent 循环
npm run demo:prepare  # 干净的 .demo/：预置工程、复用模型设置、预热客户端导出
npm run demo:web      # http://127.0.0.1:4173，使用 .demo/
```

录屏分镜、OBS 设置、60 秒/3 分钟脚本见 [`docs/demo.md`](docs/demo.md)。

`npm run smoke` 会启动一个本地假模型，验证：工具调用 → 证据校验 → 编造行号被丢弃 → 报告落盘。CI 在 Windows/Ubuntu × Node 22/24 上跑同一套。

## Agent 怎么工作

```
analyze
  ├─ 1. 跑确定性基线（8 条工具）→ 页/器件/网络/BOM/检查状态
  ├─ 2. 把「工程事实 + 已知问题 + 未实现检查」发给模型
  ├─ 3. 循环：模型输出 {"tool":...,"args":...}
  │        → 代码执行工具（只读、有预算）
  │        → 结果回喂（超过 6KB 截断）
  │        → 模型再决定下一步，或 {"final":{...}}
  ├─ 4. 校验 final：文件在工程内、行号存在、该行非空；否则丢弃
  ├─ 5. 合并：基线保留；同证据同检查标复核；其余作为 Agent 新结论
  └─ 6. 报告：Agent 结论 + 做了什么 + 还不能确定 + 建议顺序 + 被丢弃的结论
```

工具：`overview` / `run_check` / `query_net` / `query_component` / `search` / `read_lines`。全部实现于 [`src/agent/`](src/agent/)，协议是纯 JSON（不依赖各家 function-calling），因此任何 OpenAI 兼容代理都能跑，也方便测试与回放。

## 界面

```bash
npm run boardwrench
#   界面   http://127.0.0.1:4173
#   工程根 ./samples
#   登记表 ./.boardwrench/projects.json
```

**主页只有一个输入框。** 粘工程路径，或从「浏览…」选一个工程/文件，点「**用这个文件**」只做登记（加入工程列表、填好路径），**不会自动分析**；什么时候分析由你点「**分析**」决定。

「浏览…」能访问整台电脑：Windows 盘符、主目录/桌面/文档/下载都在，目录和文件一起列；
可以直接选 `.eprj2` / `.eprj3` / `.net` 文件（`.eprj3` 会自动归一到它所在的工程目录），
也可以选包含工程的文件夹。单击选中、双击或点「用这个文件」只登记，不会自动跑分析。

界面上能直接看到 Agent 在做什么：

```
programmer v1 / P1        2 页 · 38 器件 · 32 网络
工具基线：3 条问题 · 346 项有结论 · 86 项未判定
Agent 启动（deepseek-v4.1-flash），最多 7 步
[1] query_component {"designator":"CN2"}
    → 2 个匹配：CN2, CN2
[2] query_net {"name":"TXD"}
    → 2 个匹配，首个 TXD 有 1 个引脚
✓ 结论 3 条，丢弃无证据结论 0 条
```

随后是 Agent 总结、工具轨迹、未确定项、建议顺序，以及逐条问题卡片（工具 / AGENT 标记，复核与升级会写在一起）。报告写到 `.boardwrench/reports/<工程名>-<短哈希>/`，界面「打开」直接取刚写的那份，不重跑分析。

左栏是统一的**对话记录**：

- 每次「分析」自动落一条记录：工程、时间、模式（Agent / 基线 / 未解析）、结论摘要、问题数、页数；
- 点一条记录恢复当时的完整结果（Agent 总结、工具轨迹、逐条问题、报告链接）；
- 追问与回答也会写回同一条记录；
- 支持搜索、单条删除、清空；记录存在 `.boardwrench/conversations.json` + `conversations/<id>.json`，最多保留 200 条。
- 另外两栏：工程（添加/移除/选择）与环境（模型、8/13 覆盖、未实现项、隐私提示）。

选择工程只填路径，点「分析」才真正开始；不会因为你选了个文件就自动跑。

## 模型接入

### 在界面里选（推荐）

`npm run boardwrench` → 左栏「环境」→「模型」：

- **服务**：DeepSeek / 通义千问 Qwen / 硅基流动 SiliconFlow
- **模型**：DeepSeek Chat / Reasoner；Qwen Plus / Max / Turbo / Long；SiliconFlow 上的 DeepSeek V3/R1、Qwen2.5 72B/Coder 等
- **API Key**：只写一次，之后显示为 `sk-…abcd`；留空保存表示不改
- **Base URL**：留空用默认地址（代理/私有网关时可改）
- **保存 / 测试连接 / 清除**

| 服务 | 默认地址 | 模型 | Key 环境变量 |
|---|---|---|---|
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat`、`deepseek-reasoner` | `DEEPSEEK_API_KEY` |
| 通义千问 Qwen | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus`、`qwen-max`、`qwen-turbo`、`qwen-long` | `DASHSCOPE_API_KEY` |
| 硅基流动 SiliconFlow | `https://api.siliconflow.cn/v1` | `deepseek-ai/DeepSeek-V3`、`deepseek-ai/DeepSeek-R1`、`Qwen/Qwen2.5-72B-Instruct`、`Qwen/Qwen2.5-Coder-32B-Instruct` 等 | `SILICONFLOW_API_KEY` |

设置保存在本机 `.boardwrench/settings.json`（文件权限 600，目录已 gitignore）；`/api/env` 只返回脱敏后的 key。
硅基流动国内站是 `api.siliconflow.cn`，海外站可把 Base URL 改成 `https://api.siliconflow.com/v1`。
**Key 是明文存在本机，别把 `.boardwrench/` 提交或同步到公共位置。**

### 命令行

```bash
boardwrench analyze --provider deepseek --model deepseek-chat --project <工程>
boardwrench analyze --provider qwen --model qwen-plus --project <工程>
boardwrench analyze --provider siliconflow --model deepseek-ai/DeepSeek-V3 --project <工程>
# 也可以只配环境变量：DEEPSEEK_API_KEY / DASHSCOPE_API_KEY
```

优先级：显式参数 → `.boardwrench/settings.json` → `BOARDWRENCH_AI_*` → 服务商环境变量 → `~/.pi/agent`。
`--no-ai` 真正关闭模型；没有可用模型时仍可跑确定性基线。

| 用途 | 状态 | 约束 |
|---|---|---|
| **Agent 分析** | 已实现 | 只读工具、≤7 步、证据必须过代码校验 |
| 误报仲裁 | 已实现 | 只能降级为提示，不删除告警；输出不合法保持原样 |
| 对话解释 | 已实现 | 只能用上下文里出现的位号/网络 |
| 约束抽取 / 补丁闭环 | 未实现 | 见 [`docs/ai-layer.md`](docs/ai-layer.md) |

隐私：Agent 与仲裁会把**器件/网络/证据行摘要**发送到模型服务，不传原始工程压缩包。一次真实分析的用量约 1 万 token，记在 `agent.tokens` 里。

## 测试

```bash
npm test
```

172 项，约 20 秒；不需要客户端 / 网络 / API Key。本机装了 `lceda-pro` 时会额外跑一次真实导出集成，没装就自动 skip：

| 测试 | 作用 |
|---|---|
| `TC0-checks-index` | 清单表格式、ID 连续、done 必须有测试文件、README 与清单一致 |
| `TC1-eval-cases` | 评测案例格式 |
| `TC2-samples` | 官方 `format validate` 验 samples（无客户端则 skip） |
| `TC3-netlist-fixture` | 真实网表解析行为 |
| `TC4-cli` | 退出码、报告、`--json`、`doctor`、错误路径不抛栈 |
| `TC5-eprj3` | 记录流、直读建图、**与客户端网表逐引脚对账** |
| `TC6-ai` | 仲裁契约、缓存校验、对话上下文 |
| `TC7-web` | 界面接口、Host/Origin 拒绝、BOM 自动匹配、仲裁后报告同步 |
| `TC9-ui-css` | 界面样式防回归 + 脚本语法 |
| `TC10-evidence` | **证据链**：文件存在、行号不越界、引脚/属性指向正确库文件 |
| `TC11-report` | 清单/注册表/README 一致、五态、退出码、未判定不写成通过 |
| `TC12-values` | `4R7=4.7R`、`VCC_5V→5V`、信号名不当电源轨 |
| `TC13-agent` | **Agent 契约**：工具循环、证据丢弃、不能删基线、可升级严重度、步数收尾、无模型降级、Web SSE |
| `TC14-empty` | 空 `.eprj2` 不能显示「没有发现问题」；客户端导出（有客户端时）真实跑一遍 |
| `TC15-conversations` | 分析记录：保存 / 列表 / 恢复 / 追问落库 / 删除 / 清空 |
| `TC16-models` | 模型层：DeepSeek/Qwen 注册、显式参数、设置文件、脱敏、测试连接、换服务不串 Key |
| `CH-00/01/03/06/07/08/09/11-*` | 每条工具的正例与反例 |

## 内部文档

| 文件 | 作用 |
|---|---|
| [`docs/checks.md`](docs/checks.md) | 13 条检查的唯一来源，含判据与误报防护 |
| [`docs/ai-layer.md`](docs/ai-layer.md) | Agent 循环、工具、证据闸门、成本 |
| [`src/client/lceda.mjs`](src/client/lceda.mjs) | 客户端导出：documents 为空的 .eprj2 如何重建网表 |
| [`docs/cli.md`](docs/cli.md) | 入口设计与实现状态 |
| [`docs/constraints.md`](docs/constraints.md) | 约束库 schema（当前只有 I2C 地址表） |
| [`docs/verification.md`](docs/verification.md) | 技术验证记录（对账、旋转方向、坐标吸附） |
| [`docs/demo.md`](docs/demo.md) | 演示环境、60 秒/3 分钟分镜、OBS 录制检查清单 |
| [`docs/playbook.md`](docs/playbook.md) | 项目推进报告与风险登记册 |
| [`LIMITATIONS.md`](LIMITATIONS.md) | 能力边界、证据语义、未实现项 |
| [`SECURITY.md`](SECURITY.md) | 本地服务边界、模型数据流、历史清理 |
| [`ACCEPTANCE.md`](ACCEPTANCE.md) | 验收表与实测状态 |

## 数据来源与安全

全部数据来自本机工程文件，只读；`check` 不联网。界面只绑定 `127.0.0.1`，校验 Host/Origin，未登记且不在根目录内的工程会被拒绝。详见 [`SECURITY.md`](SECURITY.md)。

## 不做什么

- 不生成原理图和 PCB，不做布局布线、SPICE/SI/PI、高速诊断
- 不替代 DRC/ERC
- 不修改原始工程
- 不让模型直接读整个工程或任意文件：只能通过工具、只看给定范围
- 不承诺「查完一定没问题」：未实现检查、未判定项、Agent 的 unknowns 都会写出来
