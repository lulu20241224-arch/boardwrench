# 板手 BoardWrench

![CI](https://github.com/lulu20241224-arch/boardwrench/actions/workflows/ci.yml/badge.svg)

> 输入一个嘉立创EDA工程，输出一份**每条结论都能点回原处**的问题清单。

## 屏 1 · 它做什么

把一个嘉立创EDA工程读进来，查出里面自相矛盾的地方，给出一份带定位的问题清单，并告诉你下一步改哪个值或测哪一点。

```
输入  .eprj3 工程文件夹 / 装着 .eprj2 的目录 / 导出的 Protel2 网表
      BOM 可选：给了查 CH-01/CH-03，工程目录里有就自动发现
输出  REPORT.md + REPORT.html —— 每条问题带位号、文件与行号、判据、可能的误报、下一步
      退出码 0 通过 / 1 发现问题 / 2 数据不足 / 3 环境错误
```

**当前状态：v0.8.0 可跑。** 已实现 **8/13** 条检查（CH-00 网表自洽、CH-01/CH-03 BOM 对比、CH-06 电源树、CH-07 耐压降额、CH-08 地址与片选、CH-09 I2C 上拉、CH-11 悬空网络与单引脚连接）。三个入口跑同一套检查：`.eprj3` 直读、`.eprj2` 直读、导出的 Protel2 网表。其余 5 条在 [`docs/checks.md`](docs/checks.md) 里标 `todo`，报告与界面会**明确列出没跑的那几条**。

三条硬规矩：

1. **每个结论都能点回原处。** 证据是「文件 + 行号」，`TC10-evidence` 会逐条打开文件核对行号范围，直读 `.eprj3` 时引脚证据指向符号库的 PIN 行、耐压证据指向器件库文档。
2. **没判定不等于通过。** 报告把每条检查分成「通过 / 部分未判定 / 未判定 / 不适用 / 有问题」，未判定项单独列出，不会混进「通过」。
3. **模型只能降级，不能删除告警。** 仲裁结果会重写报告，磁盘上的结论和界面一致。

一条真实结论长这样（`samples/real-01`，直读 `.eprj3`，不装客户端）：

```
[需要确认] CH-11 · 网络 TXD 只连了 1 个引脚
判据  只连到 U1-2，另一端没有连接，实物上是断的
证据  sch/programmer v1/P1.esch2:448   网络 TXD
      symbol/CH340C.esym:16            U1-2 TXD
建议  确认另一端是否漏连；若该网络故意只连一端（如测试点），可忽略
误报  若另一端在另一张图页上，单页网表看不出跨页连接，可能误报
```

注意第二行证据：引脚定义在**符号库文件**里，报告就指到符号库文件。`TC10-evidence` 会打开每一份证据文件、核对行号范围——不是「格式上有行号」，是「这一行真的存在且不是空行」。

本项目参加 `#嘉立创EDA CLI API AI硬件开发工具生态热身赛`，AI Agent 赛道，个人参赛，Apache-2.0。

## 屏 2 · 能查什么

13 条，全部列在 [`docs/checks.md`](docs/checks.md)，带判据、误报防护和依赖数据。**已实现 8 条**（下表标 ✅），其余标 `todo`。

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

**做减法原则：** 宁可 8 条不报错，也不上线 12 条半准。误报一次就没人用了，漏报一次用户只是觉得还嫩。拿不到手册参数的检查一律输出 `UNKNOWN`，不猜。

**没跑的那 5 条会出声。** 报告底部、`--json` 的 `coverage.missing`、界面左栏都列出 CH-02/04/05/10/12，并标清单状态。工具的沉默不冒充「没问题」。

## 屏 3 · 怎么用

```bash
# 模式一：直接读工程（.eprj3 文件夹，或装着 .eprj2 的目录）
node bin/boardwrench.mjs check --project <工程目录> [--bom <BOM>] [--out <目录>]

# 环境自检：Node / node:sqlite / 模型 / 已实现检查 / 下一步
node bin/boardwrench.mjs doctor

# 只诊断：这些文件里到底有没有设计数据
node bin/boardwrench.mjs inspect <文件或目录>

# 模式二：读导出的网表
node bin/boardwrench.mjs check <网表文件...> [--bom <BOM>] [--out <目录>] [--json]
```

导出网表的办法（CLI，一次取一页）：

```js
const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
for (const pg of pages) {
  await eda.dmt_EditorControl.openDocument(pg.uuid);        // 必须先激活图页
  await eda.sch_Document.waitForAllDocsConsistent();        // 等画布落稳，否则导到旧网表
  const f = await eda.sch_ManufactureData.getNetlistFile(pg.name, 'Protel2');
  await eda.sys_FileSystem.saveFile(await f.text(), `${pg.name}.net`);
}
```

`--bom` 接受 xlsx（嘉立创导出）、csv（下单导出）、json（数组的数组）三种，启用 CH-01 与 CH-03：

```bash
node bin/boardwrench.mjs check samples/real-01/netlist/page_programmer-v1.net \
  --bom samples/real-01/bom/bom_P1_e433d8c3.xlsx --out out/v1
```

退出码：`0` 通过 / `1` 发现问题 / `2` 数据不足 / `3` 环境错误。

### 演示：同一块板的两个版本

```bash
npm run demo:project   # 直接读 .eprj3，两页都跑，报 3 条（v1 页的 CN2 悬空）
npm run demo:v1        # 读导出的网表，同一页，同样报 3 条
npm run demo:v2        # v2 页，修好后 0 条
npm run verify:eprj3   # 对账：自建图 vs 客户端网表，逐引脚比
```

`v1` 的 7 脚排针 CN2 完全悬空、TXD/RXD 各只连一端——这是真实工程里真实存在的缺陷，`v2` 把它连上了。报告在 `out/v1/REPORT.html` 与 `out/v2/REPORT.html`。

## 现在能跑的东西

```bash
cd boardwrench
npm test          # 147 项，约 15 秒
npm run smoke     # 一条命令跑完演示链：退出码 / 报告 / --json / doctor
```

`npm test` 跑 140+ 项测试（约 15 秒），不需要装 EDA 客户端、不需要联网、不需要 API Key。干净 clone 上少数依赖私有样例或客户端的用例会标注 skip，不会假装跑过：

| 测试 | 作用 |
|---|---|
| `TC0-checks-index` | 强制 `docs/checks.md` 的清单表：13 行、ID 连续、字段非空、标 `done` 的检查必须有测试文件、README 摘要必须与清单一致 |
| `TC1-eval-cases` | 校验 `evals/cases/` 每个案例的 `expect.json` 完整、来源 URL 可核对 |
| `TC2-samples` | 用官方 `format validate` 校验 `samples/min-01`、`min-02` |
| `TC3-netlist-fixture` | 锁住真实工程网表的解析行为（器件/网络数、位号可非规则、网表带立创参数） |
| `TC4-cli` | 退出码、报告文件、空输入、`--json` |
| `TC5-eprj3` | 记录流解析（墓碑、ticket 合并）、直读建图、**与客户端网表逐引脚对账** |
| `TC6-ai` | 仲裁契约（只降级不删除、不合法保持原样、次数上限、缓存）、对话上下文 |
| `TC7-web` | 界面接口：首页、工程列表、检查、SSE 对话、越界路径拒绝、Host/Origin 校验 |
| `TC9-ui-css` | 界面样式防回归 + 界面脚本语法 |
| `TC10-evidence` | **证据链**：每条证据的文件存在、行号不越界、引脚/属性指向正确的库文件 |
| `TC11-report` | 清单（docs/checks.md）、注册表、README 三处一致；状态四态；退码；报告不把未判定写成通过 |
| `TC12-values` | 值归一化（4R7=4.7R）与电源轨电压推断（VCC_5V / VDD_3V3 / P3V3） |
| `CH-00/01/03/06/07/08/09/11-*` | 每条检查的正例与反例（共 8 个文件） |

一条命令验证整条链（不需要客户端、不联网、不花 token）：

```bash
npm run smoke
# ✔ v1 网表退出码 1（CN2 悬空）
# ✔ eprj3 报告自动用上 BOM
# ✔ eprj3 引脚证据指向符号库
# ✔ --json 可解析且是摘要（5.5KB，不再塞整张图）
# ✔ 非工程目录退出码 3 且无调用栈
# 全部通过
```

## 界面

```bash
npm run boardwrench
# 板手 BoardWrench
#   界面   http://127.0.0.1:4173
#   工程根 ./samples
#   登记表 ./.boardwrench/projects.json
```

**主页只有一个输入框。** 把 `.eprj3` 工程文件夹的路径粘进去，点「开始分析」，结果往下流；每分析一个工程就在下面叠一块，带时间和统计。

一块结果里包含：

```
real-01            2 页 · 38 器件 · 32 网络     1 必须修  2 需确认   14:03
────────────────────────────────────────────────────────────
判定 346 项，未判定 86 项。未判定是缺数据，不等于通过。
BOM 已配到 programmer v1 / P1
  ┌ 器件 CN2 完全未连接            必须修  CH-11
  │ 判据 / 证据 sch/programmer v1/P1.esch2:129 / 下一步 / 可能的误报
  └ 模型仲裁（点「误报仲裁」后出现，同时重写磁盘上的报告）
输出文件（打开的是刚写的那份，不重跑分析）
  MD    C:\...\.boardwrench\reports\real-01-d974d5\REPORT.md     [打开][复制路径]
  HTML  C:\...\.boardwrench\reports\real-01-d974d5\REPORT.html   [打开][复制路径]
追问这个工程…                                    [问] [误报仲裁]
```

**BOM 自动发现**：工程目录里（或旁边 `bom/` 下）有名字含 `bom` 的 xlsx/csv/json 就直接用上，匹配到位号才算数；一个都对不上就退回「未判定」，不硬配。

左栏是 VSCode 式的：最左一条活动栏（资源管理器 / 工程 / 环境），右边是当前面板。

| 面板 | 内容 |
|---|---|
| 资源管理器 | 可折叠文件树，按扩展名配色的文件图标，出问题的文件带黄点；点带黄点的文件会滚到对应问题卡片并闪一下。顶部有「全部折叠」「刷新」。 |
| 工程 | 添加 / 移除工程，按最近打开排序；点一下直接分析。 |
| 环境 | 模型、模型来源、隐私提示、工程根、登记表路径、13 条检查（已实现 / 未实现分开列）。 |

报告写到 `<登记表目录>/reports/<工程名>-<短哈希>/`，界面上可以直接打开或复制路径。

## 模型接入

模型干两件事，契约写死：

| 用途 | 做了什么 | 不允许做什么 |
|---|---|---|
| **误报仲裁** | 读告警 + 相关网络/器件上下文，判 `real` / `likely_false` / `unsure` | 不能删除告警，只能把严重度降级为「提示」；输出不合法就保持原样 |
| **对话解释** | 用检查结果与工程上下文回答追问，给下一步动作 | 不能用上下文里没出现的位号与网络 |

零配置：自动读本机 `~/.pi/agent/models.json` 与 `auth.json`，也可以用 `BOARDWRENCH_AI_BASE_URL / BOARDWRENCH_AI_API_KEY / BOARDWRENCH_AI_MODEL` 覆盖。**没有模型时一切照常，只是不能自由问答与仲裁。**

隐私：追问与仲裁会把**器件/网络摘要**（不是原始工程文件）发送到模型服务；界面「环境」面板会写明这一点，`--no-ai` 与 `npm run boardwrench -- --no-ai` 会真正关闭模型。仲裁的 token 用量记在 `stats.tokens` 里。

```bash
npm run demo:ai    # 检查 + 仲裁，报告里带上模型的判断与依据
```

## 内部文档

| 文件 | 作用 |
|---|---|
| [`docs/playbook.md`](docs/playbook.md) | 项目推进报告：决策日志、事实基线、周计划、风险登记册、48 小时下一步 |
| [`docs/checks.md`](docs/checks.md) | 13 条检查的唯一来源（注册表、报告、README 都由测试强制对齐） |
| [`LIMITATIONS.md`](LIMITATIONS.md) | 当前能力边界、未实现项、样例许可状态、证据语义 |
| [`docs/verification.md`](docs/verification.md) | 技术验证记录 |
| [`docs/ai-layer.md`](docs/ai-layer.md) | AI 干什么、禁止干什么、成本 |
| [`docs/constraints.md`](docs/constraints.md) | 约束库 schema 与种子清单 |
| [`docs/cli.md`](docs/cli.md) | 入口、退出码、HTML 报告、话术（顶部标了实现状态） |
| [`SECURITY.md`](SECURITY.md) | 本地服务边界、模型会带什么出去、样例数据与历史清理 |

## 数据来源

全部走嘉立创EDA专业版客户端与本机工程文件，不联网推断。工程只读副本，不写原始工程。

## 不做什么

- 不生成原理图和 PCB
- 不做自动布局布线
- 不做 SPICE / SI / PI 仿真
- 不替代 DRC / ERC
- 不做高速电路诊断
- 不改原始工程文件（写操作只发生在副本上，且仅限改值、改料号、标 DNP）
