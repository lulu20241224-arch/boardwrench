# 板手 BoardWrench

## 屏 1 · 它做什么

把一个嘉立创EDA工程读进来，查出里面自相矛盾的地方，给出一份带定位的问题清单，并告诉你下一步改哪个值或测哪一点。

```
输入：一个 .eprj3 工程（原理图、PCB、BOM、坐标）
输出：REPORT.md —— 每条问题带位号、网表行号或原理图坐标，附判据和误报说明
```

**当前状态：v0.1.0 可跑。** 已实现 8 条检查（CH-00 网表自洽、CH-11 悬空与单引脚连接、CH-01/CH-03 BOM 对比、CH-06 电源树、CH-07 耐压降额、CH-08 地址与片选、CH-09 I2C 上拉），输入是导出的 Protel2 网表 + 可选 BOM，输出 `REPORT.md` 与单文件 `REPORT.html`。其余 5 条在 [`docs/checks.md`](docs/checks.md) 里标 `todo`。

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

## 屏 3 · 怎么用

```bash
# 模式一：直接读工程（.eprj3 文件夹，或装着 .eprj2 的目录）
node bin/boardwrench.mjs check --project <工程目录> [--bom <BOM>] [--out <目录>]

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
npm test
```

`npm test` 跑 52 项测试，不需要装 EDA 客户端、不需要联网、不需要 API Key：

| 测试 | 作用 |
|---|---|
| `TC0-checks-index` | 强制 `docs/checks.md` 的清单表：13 行、ID 连续、字段非空、标 `done` 的检查必须有测试文件、README 摘要必须与清单一致 |
| `TC1-eval-cases` | 校验 `evals/cases/` 每个案例的 `expect.json` 完整、来源 URL 可核对 |
| `TC2-samples` | 用官方 `format validate` 校验 `samples/min-01`、`min-02` |
| `TC3-netlist-fixture` | 锁住真实工程网表的解析行为（器件/网络数、位号可非规则、网表带立创参数） |
| `TC4-cli` | 退出码、报告文件、空输入、`--json` |
| `TC5-eprj3` | 记录流解析（墓碑、ticket 合并）、直读建图、**与客户端网表逐引脚对账** |
| `TC6-ai` | 仲裁契约（只降级不删除、不合法保持原样、次数上限、缓存）、对话上下文 |
| `TC7-web` | 界面接口：首页、工程列表、检查、SSE 对话、越界路径拒绝 |
| `CH-00/01/03/06/07/08/09/11-*` | 每条检查的正例与反例（共 8 个文件） |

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
判定 71 项，未判定 28 项。
  ┌ 器件 CN2 完全未连接            必须修  CH-11
  │ 判据 / 证据 sch/programmer v1/P1.esch2:129 / 下一步 / 可能的误报
  └ 模型仲裁（点「误报仲裁」后出现）
输出文件
  MD    C:\...\.boardwrench\reports\real-01-d974d5\REPORT.md     [打开][复制路径]
  HTML  C:\...\.boardwrench\reports\real-01-d974d5\REPORT.html   [打开][复制路径]
追问这个工程…                                    [问] [误报仲裁]
```

左栏是 VSCode 式的：最左一条活动栏（资源管理器 / 工程 / 环境），右边是当前面板。

| 面板 | 内容 |
|---|---|
| 资源管理器 | 可折叠文件树，按扩展名配色的文件图标，出问题的文件带黄点；点带黄点的文件会滚到对应问题卡片并闪一下。顶部有「全部折叠」「刷新」。 |
| 工程 | 添加 / 移除工程，按最近打开排序；点一下直接分析。 |
| 环境 | 模型、模型来源、工程根、登记表路径、13 条检查的清单。 |

报告写到 `<登记表目录>/reports/<工程名>-<短哈希>/`，界面上可以直接打开或复制路径。

## 模型接入

模型干两件事，契约写死：

| 用途 | 做了什么 | 不允许做什么 |
|---|---|---|
| **误报仲裁** | 读告警 + 相关网络/器件上下文，判 `real` / `likely_false` / `unsure` | 不能删除告警，只能把严重度降级为「提示」；输出不合法就保持原样 |
| **对话解释** | 用检查结果与工程上下文回答追问，给下一步动作 | 不能用上下文里没出现的位号与网络 |

零配置：自动读本机 `~/.pi/agent/models.json` 与 `auth.json`，也可以用 `BOARDWRENCH_AI_BASE_URL / BOARDWRENCH_AI_API_KEY / BOARDWRENCH_AI_MODEL` 覆盖。**没有模型时一切照常，只是不能自由问答与仲裁。**

```bash
npm run demo:ai    # 检查 + 仲裁，报告里带上模型的判断与依据
```

## 内部文档

| 文件 | 作用 |
|---|---|
| [`docs/playbook.md`](docs/playbook.md) | 项目推进报告：决策日志、事实基线、周计划、风险登记册、48 小时下一步 |
| [`docs/checks.md`](docs/checks.md) | 12 条检查的唯一来源 |
| [`docs/verification.md`](docs/verification.md) | 技术验证记录 |
| [`docs/ai-layer.md`](docs/ai-layer.md) | AI 干什么、禁止干什么、成本 |
| [`docs/constraints.md`](docs/constraints.md) | 约束库 schema 与种子清单 |
| [`docs/cli.md`](docs/cli.md) | 入口、退出码、HTML 报告、话术 |

## 数据来源

全部走嘉立创EDA专业版客户端与本机工程文件，不联网推断。工程只读副本，不写原始工程。

## 不做什么

- 不生成原理图和 PCB
- 不做自动布局布线
- 不做 SPICE / SI / PI 仿真
- 不替代 DRC / ERC
- 不做高速电路诊断
- 不改原始工程文件（写操作只发生在副本上，且仅限改值、改料号、标 DNP）
