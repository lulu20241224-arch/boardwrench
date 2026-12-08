# 板手 BoardWrench

## 屏 1 · 它做什么

把一个嘉立创EDA工程读进来，查出里面自相矛盾的地方，给出一份带定位的问题清单，并告诉你下一步改哪个值或测哪一点。

```
输入：一个 .eprj3 工程（原理图、PCB、BOM、坐标）
输出：REPORT.md —— 每条问题带位号、网表行号或原理图坐标，附判据和误报说明
```

**当前状态：W1 骨架。**仓库里现在有检查清单、验收标准、评测案例格式和两个可运行的测试。工具命令一个都还没实现。每完成一条检查，`docs/checks.md` 里的状态才会从 `todo` 改成 `done`。

本项目参加 `#嘉立创EDA CLI API AI硬件开发工具生态热身赛`，AI Agent 赛道，个人参赛，Apache-2.0。

## 屏 2 · 能查什么

12 条，全部列在 [`docs/checks.md`](docs/checks.md)，带判据、误报防护和依赖数据。当前状态全部为 `todo`。

| ID | 检查 |
|---|---|
| CH-01 | BOM 与原理图位号不一致 |
| CH-02 | DNP 标记冲突（BOM / 原理图 / 实装三处） |
| CH-03 | 位号属性不一致（value / mpn / footprint 两处不同） |
| CH-04 | 封装焊盘数与符号引脚数不等 |
| CH-05 | 固件 pinmap 与网表不一致 |
| CH-06 | 电源树断链（有负载无源 / 有源无负载） |
| CH-07 | 耐压降额不足 1.5× |
| CH-08 | 地址与片选冲突（I2C 地址重复 / SPI 片选复用） |
| CH-09 | 上拉/下拉缺失或越界（阻值不在区间内） |
| CH-10 | 晶振负载电容与手册不符 |
| CH-11 | 悬空网络与 DNP 残留 |
| CH-12 | 坐标文件与 PCB 位号不一致 |

**做减法原则：** 宁可 8 条不报错，也不上线 12 条半准。误报一次就没人用了，漏报一次用户只是觉得还嫩。拿不到手册参数的检查一律输出 `UNKNOWN`，不猜。

## 屏 3 · 怎么用

```
# 计划中的命令（W4 起可用，现在全部未实现）
boardwrench export  <project.eprj3> --out out/          # 导出 netlist / bom / drc / pos
boardwrench graph   <project.eprj3> --scope rails       # 看电源树
boardwrench check   <project.eprj3> --json              # 跑检查，输出报告
```

计划中的退出码约定（供 CI 使用）：`0` 全部通过 / `1` 发现问题 / `2` 无法判定（数据缺失）。

## 现在能跑的东西

```bash
cd boardwrench
npm test
```

`npm test` 跑两个测试，都不需要装 EDA 客户端，也不需要联网：

- `TC0-checks-index`：解析 `docs/checks.md` 的清单表，强制 12 行、ID 连续、字段非空、状态合法、标 `done` 的检查必须有对应测试文件
- `TC1-eval-cases`：校验 `evals/cases/` 下每个案例的 `expect.json` 必填字段完整、来源 URL 可核对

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
