# samples

两个最小工程，用来在没有别人的板子时自测整条链。

| 目录 | 怎么来的 | 用途 |
|---|---|---|
| `min-01` | 手写，只用了官方格式文档 + `format validate` 反复校验 | 证明「不经过客户端也能造出一个合法工程」 |
| `min-02` | 从 min-01 复制，用 CLI 打开、用 Source API 写一条导线、等落盘屏障 | 证明「写 → 落盘 → 磁盘文件被客户端改写 → 官方校验通过」 |
| `real-01` | 用户提供的真实 `.epro2`（ESP32 + CH340C 烧录器），经官方导入接口进客户端后导出 Protel2 网表 | 第一个真实数据：19 器件 / 15–17 网络每页，锁进 `TC3` 测试 |

`min-01` / `min-02` 是 0 器件的最小工程，验证结构；`real-01` 是真实工程，提供器件、网络与立创参数，够跑检查。

## EDA测试工程（用户提供，未进仓库）

8 个 `.eprj2`（SQLite 单文件工程）。**只有 `蓝牙音响.eprj2` 带设计数据**（1 张原理图 + 1 块 PCB + 91 条库条目），
其余 7 个的 `documents` / `coppers` / `texts` 三张表都是空的，只剩 `history_data` 历史快照 —— 客户端打开也是空工程。

用 `npm run inspect samples/EDA测试工程` 可以逐文件核对。这批文件约 31MB 且未确认许可，`.gitignore` 已排除。

`_private/` 与 `samples/*.epro2`、`samples/*.eprj2` 已在 `.gitignore` 里排除：原始二进制含作者账号信息且体积大。`real-01` 只保留导出的网表文本。

## 一个 `.eprj3` 工程最少需要什么

```
min-01/
├── min-01.eprj3                # 工程清单（纯 JSON，不是记录流）
└── sch/
    └── Sch1/
        └── Sch1.esch2          # 原理图页，记录流
```

三行就能让图页通过官方校验：

```
{"type":"DOCHEAD","ticket":1}||{"docType":"SCH_PAGE","uuid":"ae038fff0b42ee51","client":"6a2b3c4d5e6f7788","updateTime":1764800000000}|
{"type":"CANVAS","id":"CANVAS","ticket":2}||{"originX":0,"originY":0,"yAxisDirection":"up"}|
{"type":"META","id":"META","ticket":3}||{"schematic":"bb149aa20c53ff62","title":"Sch1","source":"","zIndex":null}|
```

- `DOCHEAD` 那一行**没有 `id`**，内部必须有 `docType` / `uuid` / `client`
- `CANVAS` 与 `META` 的 `id` 是固定单例名
- `META.schematic` 指向的 uuid 不需要事先存在。客户端打开时会按这个 uuid 自动补一份原理图文档（`Sch1.ecfg`），并在清单里登记
- 清单 `min-01.eprj3` 写 `{}` 也能打开。客户端打开后会自己补全

## 客户端打开后自己补了什么

`min-02` 被打开并写过一次，多出来和变化的东西：

| 变化 | 说明 |
|---|---|
| 多出 `sch/Sch1/Sch1.ecfg` | 原理图（`SCH` 文档）的容器记录，客户端自动补 |
| `min-02.eprj3` 从 `{}` 变成完整清单 | `profile.schematics` / `profile.sheets` 被填上，带 `version` 与 `updateTime` |
| `DOCHEAD` 被改写 | `ticket` 从 1 变 5；`client` 从十六进制变成 `c36de548077fa405#api-source`；多了 `version` / `editVersion` / `user` |
| 写入的图元 | `WIRE` + `LINE` + `ATTR(NET=VCC)` 三行，全部带 `yAxisDirection:"up"` |

## 解析时要注意的三件事

1. **`client` 字段不是恒为十六进制。** 实测见到三种：`6a2b3c4d5e6f7788`（十六进制）、`c36de548077fa405#api-source`（带 `#` 后缀）、`folder-recover`（纯字符串）。官方文档说"16 位小写十六进制"，实际不是。按 `ticket` / `client` 合并记录时不能对 `client` 做十六进制假设，也不要做数值比较，按字符串比。
2. **`.eprj3` 清单不是记录流。** `format validate` 会直接拒掉它（`UNSUPPORTED_FORMAT`）。它是 `{profile:{...}}` 的普通 JSON。
3. **原理图坐标是 Y 向上的笛卡尔坐标**（`yAxisDirection:"up"`），云端格式是 Y 向下。做坐标比较（CH-12）前先看这个字段。

## 公开前要处理

`min-02` 的 `DOCHEAD` 里有写入当时的账号信息：

```
"user":{"uuid":"0819f05c4eef4c71ace90d822a990e87","nickname":"LCSC","username":"LCSC"}
```

看着像客户端的公共账号，不是个人身份。要公开发布的话，最稳的做法是重新跑一遍 min-02 的生成过程，而不是手改这一行（手改就破坏了"客户端真实写出"的证据）。

## 校验

```bash
npm run verify:samples
```

对 `samples/` 下每个记录流文件跑 `lceda-pro format validate`，任何 ERROR 都算失败。没有安装客户端时这个脚本会跳过并提示。
