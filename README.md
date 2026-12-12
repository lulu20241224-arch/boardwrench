# 板手 BoardWrench

把一个嘉立创EDA工程交给 Agent：模型自己调用只读工具取证，代码校验每条结论的**文件与行号**，最后输出一份能直接照着改的问题报告。

> 当前版本：v0.9.5 · Apache-2.0 · Node ≥ 22.6

## 能做什么

**输入**

- `.eprj3` 工程文件夹
- `.eprj2` / `.eprj` 工程文件（`documents` 为空时可用本机嘉立创EDA客户端导出网表）
- Protel2 `.net` 网表
- BOM 可选；工程目录里有就自动发现

**输出**

- `REPORT.md` / 单文件 `REPORT.html`：每条问题带位号、文件 + 行号、判据、下一步、可能的误报
- 本地对话记录：每次分析可恢复、可追加追问、可删除
- 终端摘要与稳定 `--json`，方便 CI

13 条检查里已实现 **8/13** 条工具（未实现的会在报告里明确列出，不会假装查过）：

| ID | 检查 | 状态 |
|---|---|---|
| CH-00 | 网表自洽 | ✅ |
| CH-01 | BOM 与原理图位号不一致 | ✅ |
| CH-02 | DNP 标记冲突 | todo |
| CH-03 | 位号属性不一致 | ✅ |
| CH-04 | 封装焊盘数与符号引脚数不等 | todo |
| CH-05 | 固件 pinmap 与网表不一致 | todo |
| CH-06 | 电源树断链 | ✅ |
| CH-07 | 耐压降额不足 | ✅ |
| CH-08 | 地址与片选冲突 | ✅ |
| CH-09 | I2C 上拉缺失或越界 | ✅ |
| CH-10 | 晶振负载电容与手册不符 | todo |
| CH-11 | 悬空网络与单引脚连接 | ✅ |
| CH-12 | 坐标文件与 PCB 位号不一致 | todo |

Agent 会自己决定查哪条网络、哪个器件，调用 `overview / run_check / query_net / query_component / search / read_lines` 取证；没有证据的结论会被代码丢弃。没有模型时仍可跑确定性基线。

## 在你自己电脑上部署

### 环境要求

- **Node.js ≥ 22.6**（Windows / macOS / Linux 都可以）
- **可选**：嘉立创EDA专业版客户端，仅用于 `documents` 为空的 `.eprj2` 导出网表
- **可选**：一个模型 API Key（DeepSeek / 通义千问 Qwen / 硅基流动 SiliconFlow）

零运行时依赖，不需要 `npm install`。

### 安装与启动

```bash
git clone https://github.com/lulu20241224-arch/boardwrench.git
cd boardwrench
npm test            # 可选：自检，不需要客户端/网络/API Key
npm run boardwrench
```

然后打开浏览器：

```
http://127.0.0.1:4173
```

Windows 上用 PowerShell / CMD 也是同样的命令。仓库是私有的，clone 前需要该仓库的访问权限。

## 配置模型

启动后：左栏「**环境 → 模型**」→ 选服务/模型 → 填 API Key → **保存** / **测试连接**。

| 服务 | 默认地址 | 模型 | Key 环境变量 |
|---|---|---|---|
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat`、`deepseek-reasoner` | `DEEPSEEK_API_KEY` |
| 通义千问 Qwen | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus`、`qwen-max`、`qwen-turbo`、`qwen-long` | `DASHSCOPE_API_KEY` |
| 硅基流动 SiliconFlow | `https://api.siliconflow.cn/v1` | `deepseek-ai/DeepSeek-V3`、`deepseek-ai/DeepSeek-R1`、`Qwen/Qwen2.5-72B-Instruct` 等 | `SILICONFLOW_API_KEY` |

也可以在启动前设置环境变量，或用命令行参数：

```bash
# macOS / Linux
export DEEPSEEK_API_KEY=sk-xxx

# Windows PowerShell
$env:DEEPSEEK_API_KEY="sk-xxx"

node bin/boardwrench.mjs analyze --project <工程路径> \
  --provider deepseek --model deepseek-chat
```

优先级：显式参数 → `.boardwrench/settings.json` → `BOARDWRENCH_AI_*` → 服务商环境变量 → `~/.pi/agent`。

## 怎么用

1. 点「浏览…」选工程/文件（可以访问整台电脑），点「用这个工程/文件」——**只登记，不会自动分析**。
2. 点「**分析**」才开始。界面上能实时看到 Agent 调用了哪些工具、拿到了什么。
3. 结果出来后可以看 Agent 总结、工具轨迹、逐条问题、报告；也可以在下面继续追问。
4. 左栏「对话记录」保存每次分析，点一条即可恢复当时的结论、报告和问答。

### 命令行

```bash
# Agent 分析（需要模型）
node bin/boardwrench.mjs analyze --project <工程目录或文件>

# 只跑确定性基线（不需要模型、不联网、不花 token）
node bin/boardwrench.mjs check --project <工程目录或文件>

# 环境自检
node bin/boardwrench.mjs doctor

# 网表模式
node bin/boardwrench.mjs check samples/real-01/netlist/page_programmer-v1.net
```

退出码：`0` 通过 / `1` 发现问题 / `2` 数据不足或 Agent 未完成 / `3` 环境错误。

## 输出放在哪

```
.boardwrench/settings.json          模型配置（含 Key，已 gitignore）
.boardwrench/reports/<工程>/         REPORT.md / REPORT.html
.boardwrench/conversations/          对话记录，可在界面里恢复/删除
.boardwrench/exports/ 或 out/exports/   客户端导出的网表与 BOM（如用到）
```

报告写到哪、历史记录在哪，界面上都能直接打开或复制路径。

## 边界与安全

- **8/13 条检查已实现**；未实现的 5 条、缺参数的未判定项、Agent 的 unknowns 都会在报告里写出来。沉默不代表通过。
- 证据闸门只验证「文件存在、行号存在、该行非空」，**不验证推理是否成立**；模型理由会原样展示，最终仍需人复核。
- 工具只读：不修改工程、不执行工程里的代码；本地服务只绑 `127.0.0.1` 并校验 Host/Origin。
- API Key 存在本机 `.boardwrench/settings.json`（明文，目录已 gitignore）；`/api/env` 只返回脱敏提示。不要把 `.boardwrench/` 提交或分享。
- 详细限制见 [LIMITATIONS.md](LIMITATIONS.md)，安全边界见 [SECURITY.md](SECURITY.md)，检查判据见 [docs/checks.md](docs/checks.md)。

## 许可证

Apache-2.0，见 [LICENSE](LICENSE)。
