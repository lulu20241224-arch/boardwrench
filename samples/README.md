# samples

公开仓库里只包含合成样例，不含任何用户私有工程：

| 目录 | 内容 | 用途 |
|---|---|---|
| `fixtures/` | 手写的最小 Protel2 网表（I2C 冲突、缺上拉、SPI 共用片选、电源轨） | 给 CH-08 / CH-09 与 `npm run smoke` 做正反例 |
| `min-01/` | 手写的最小 `.eprj3`（0 器件，1 张图页） | 验证 `.eprj3` 记录流/清单结构 |
| `min-02/` | 由 `min-01` 经客户端打开并写回 | 官方校验通过的写路径样例 |

可以用它们快速验证安装：

```bash
node bin/boardwrench.mjs check samples/fixtures/i2c-conflict.net
node bin/boardwrench.mjs check --project samples/fixtures --json
node bin/boardwrench.mjs doctor
```

> 早期私有工程样例与私有 `.eprj2` / 压缩包已从仓库和 git 历史中移除，不再随项目分发。
