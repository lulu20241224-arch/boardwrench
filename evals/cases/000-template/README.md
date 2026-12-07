# 000-template

格式模板，不参与统计。

复制这个目录改名成 `001-<slug>` 开始收录一个案例。要改的地方：

1. `expect.json` 全部字段换成这个案例的真实内容
2. `README.md` 写现象、楼主原话摘要、别人给出的排查建议
3. `project/` 放脱敏后的最小工程，放不了就在 JSON 里把 `has_project_files` 改成 `false`
4. `run.md` 等工具跑过之后再写

`expect.json` 里三个字段是硬要求，缺了 `TC1-eval-cases` 会失败：

- `source_url` 必须是可打开的 http(s) 地址
- `answer_source` 必须指明答案在帖子的哪个位置（楼层号、回复摘要）
- `expected_findings` 至少一条

`expected_clean` 用来记误报：这个案例里哪些检查不应该报错。空着可以，但你会在 AC3 里失去这部分的样本。
