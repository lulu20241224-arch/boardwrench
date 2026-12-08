# 立创开源平台候选工程（仅 BOM，工程文件待下载）

BOM 通过 `https://oshwhub.com/api/project/<uuid>` 的 `boms` 字段公开取得，不需要登录。
工程文件（.epro / .eprj3）需要登录后点“下载工程”，未能自动获取。

| 目录 | 名称 | 器件数 | license | 覆盖的检查 |
|---|---|---|---|---|
| `pd-stm32` | STM32最小系统开发板-V1.0 | 19 | Public Domain | CH-06 电源树 / CH-07 降额 / CH-10 晶振 / 文档一致性 |
| `ch340g` | CH340G USB转串口 （搭配BluePill使用） | 9 | GPL 3.0 | CH-06 / CH-07 / CH-09 上拉（CH340G 的 V3 脚）/ CH-10 |
| `sht30-zigbee` | 涂鸦zigbee温湿度 | 14 | GPL 3.0 | CH-08 I2C 地址（SHT30 0x44）/ CH-06 / 文档一致性 |
