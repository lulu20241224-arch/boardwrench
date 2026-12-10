# 安全与隐私

这个工具会读别人的电路工程，所以「不把数据带出去、不把本机暴露出去」是产品的一部分，不是附加项。
本文件写清现在的边界和已知缺口。

## 一、默认不联网

- `check` / `inspect` / `doctor` / 报告生成全部本地完成，零网络请求。
- 没有遥测、没有版本上报、没有「匿名使用统计」。
- 工程只读：当前版本不写任何工程文件。

## 二、本地界面只对本机开放

`npm run boardwrench` 只监听 `127.0.0.1`，并且：

| 控制 | 做了什么 | 防的是什么 |
|---|---|---|
| `Host` 校验 | 只接受 `127.0.0.1` / `localhost` / `[::1]` | DNS rebinding：恶意域名解析到 127.0.0.1 后伪装同源 |
| `Origin` 校验 | 非 GET 请求的 Origin 必须是本机 | 跨站请求伪造（CSRF） |
| 工程白名单 | 只能分析「启动根目录内」或「登记表里」的工程 | 任意路径被当工程读取 |
| 响应头 | `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer` | MIME 嗅探、点击劫持、Referer 泄漏 |

**已知缺口**：没有登录态和访问令牌。`/api/browse` 会列出本机目录（用于挑工程），不读文件内容。不要把端口映射到公网；如果需要，前面加一层带认证的反向代理。

## 三、模型调用会带什么出去

只有两处会调用模型，且都要显式触发（`--ai` 或界面上的「问 / 误报仲裁」）：

| 用途 | 发出去的内容 | 不发的 |
|---|---|---|
| 误报仲裁 | 一条告警的判据、证据摘要、相关网络/器件清单、局部上下文 | 原始工程文件、BOM 原文、文件系统路径之外的任何东西 |
| 对话解释 | 检查结果摘要 + 工程上下文（位号、网络名、器件型号） | 同上 |

- 界面「环境」面板会显示「追问与误报仲裁会把器件/网络摘要发送到模型服务」。
- `--no-ai`（`node bin/boardwrench-web.mjs --no-ai`）会真正关闭模型；未配置模型时所有检查照常。
- 模型地址来自 `BOARDWRENCH_AI_BASE_URL` 或 `~/.pi/agent/`，可以是本地代理。是否把板子信息发给第三方，由使用者决定。
- 仲裁缓存落在 `out/ai-cache/` 或 `.boardwrench/ai-cache/`，只含判断与理由，不含完整工程。缓存读回也会校验 schema，防止被手工篡改成「误报」。

## 四、样例数据

- `samples/real-01/` 来自一位用户提供的私有工程，**许可证未确认**。它只用于测试 `.eprj3` 直读、逐引脚对账与证据链；公开前必须取得作者许可或替换为合成工程。
- `samples/EDA测试工程.zip`（8 个别人的 `.eprj2`，20MB）**已从工作区与索引移除**，并加入 `.gitignore`：

  ```gitignore
  samples/**/*.zip
  samples/**/*.rar
  samples/**/*.7z
  ```

- 原始 `.epro2`、`samples/_private/`、`.boardwrench/`、`out/` 均被忽略。

### 历史清理（已推送过就必须执行）

文件从索引移除不等于从历史移除。公开仓库前执行一次：

```bash
# 仓库自带脚本：先备份 bundle，再重写历史，最后验证没有残留
tools/clean-history.sh

# 确认输出「完成」后强推（会改写 commit id，通知所有 clone 过的人重新 clone）
git push --force --all && git push --force --tags
```

脚本会删除历史里的 `samples/**/*.zip|rar|7z`、`samples/_private/`、`samples/*.epro2`、`samples/*.eprj2`。
备份 bundle 放在仓库上一级，撤销方法写在脚本输出里。

如果 `real-01` 未拿到许可，把路径换成 `samples/real-01/eprj3` 与 `samples/real-01/bom` 再跑一次，
并把 `TC5` / `TC10` 的 fixture 换成合成工程。

## 五、输入健壮性

- `.eprj3` 记录流逐行 JSON 解析，坏行记 `problems` 而不是崩溃。
- BOM（xlsx/csv/json）解析失败只会跳过该文件，不会让整次检查失败。
- `--json` 输出摘要，不包含整张图对象。
- 不执行工程里的任何脚本；`.eprj2` 只以 `readOnly` 打开 SQLite。

## 六、报告安全问题

如果发现安全或隐私问题，请不要公开贴出工程内容。开一个 issue 只写「影响 + 复现所需的最小合成文件」，
或在仓库 issue 里要求私下联系。涉及私有工程的样例会在确认后立即移除。
