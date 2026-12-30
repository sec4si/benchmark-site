# sec4.si · Agent Security Benchmark

[模型总览](https://benchmark.sec4.si/) · [任务分析](https://benchmark.sec4.si/#analysis) · [模型对比](https://benchmark.sec4.si/#compare) · [研究报告](https://benchmark.sec4.si/#report) · [发布说明](https://benchmark.sec4.si/#releases) · [公开数据索引](https://benchmark.sec4.si/data/index.json)

本站展示智能体在 53 道安全任务上的三次观测。页面根据原始得分计算均分、极差和各赛道汇总。每题仅有三次观测，极差用来描述已观察到的波动。比较模型时，还应核对采样参数和评分细则。

## 更新成绩

**每个模型版本对应 [data/results/](data/results/) 下的一份 JSON。** 推送到 `main` 后，[GitHub Actions](https://github.com/sec4si/benchmark-site/actions/workflows/pages.yml) 自动校验、构建并发布到 GitHub Pages。无需修改 HTML、JavaScript 或手写模型列表。

1. 在网站「数据与复算」中下载当前模型的 JSON，或复制[完整样例](data/results/deepseek-v4.1-flash-1214.json)。同版式 Excel 也可以先在网页中导入，再导出 JSON。浏览器导入仅供本地预览，刷新后清空。
2. 更新 `config.model`、`config.display_name` 和 `config.captured_at`，按公开题号填写每题的 `run_1`、`run_2`、`run_3`。核对 `exclusions` 是否适用于本次评测。
3. **修订成绩**时覆盖原文件。**增加模型或版本**时在 [data/results/](https://github.com/sec4si/benchmark-site/tree/main/data/results) 中新增一个文件，例如 `model-v2.json`。使用独立的模型标识和显示名。文件名以英文字母或数字开头，可含短横线、下划线和点。
4. 在 GitHub 网页提交或通过 Git 合并至 `main`。工作流成功后检查[网站](https://benchmark.sec4.si/)和[数据索引](https://benchmark.sec4.si/data/index.json)。模型按截取时间从新到旧显示，默认选中最新一份。

### 成绩字段

| 字段 | 维护方式 |
| --- | --- |
| `config.model` | 唯一模型标识，包含版本信息。 |
| `config.display_name` | 可选的唯一显示名，省略时显示模型标识。 |
| `config.captured_at` | 带时区的 ISO 8601 时间，例如 `2026-12-20T15:45:00+11:00`。 |
| `config.exclusions` | 无排除项时填 `[]`。样例中的一项代表另有一道题因缺少发行目录而未运行，不计入 53 题。 |
| 其余 `config` 字段 | 须与 [data/tasks.json](data/tasks.json) 中的 `protocol` 一致。请先核实评测配置，保留任务集指纹。 |
| `tasks` | `T01` 到 `T53` 各一次，可任意排序。每个对象只有 `task_id` 和三次 0 至 100 的数值得分。零分有效，缺测不能填零。 |

单题记录示例

```json
{"task_id":"T07","run_1":100,"run_2":100,"run_3":0}
```

不要在成绩 JSON 中保存均分、极差或百分比。题目短标题、介绍、赛道与领域统一在 [data/tasks.json](data/tasks.json) 维护。公开题号与任务的对应关系固定。若任务集、步数预算或评分方式改变，应为新版本单独建组，避免混入本组对比。

## 发布 Bench 新版本

首版 [v0.1.0](https://benchmark.sec4.si/#releases/v0.1.0) 的数据可从[对应的 Git 标签](https://github.com/sec4si/benchmark-site/tree/v0.1.0/data)取回。常规新增同一评测版本的模型只需提交成绩 JSON。网站会持续更新，复核历史数据时请使用对应标签。

以将来发布 `v0.1.2` 为例

1. 运行 `npm version 0.1.2 --no-git-tag-version` 同步更新包版本与锁文件。在 [data/releases.json](data/releases.json) 顶部添加一项，版本号填 `0.1.2`，填写发布日期、标题、摘要和各节正文。旧记录保留，按版本和日期倒序排列。
2. 运行 `npm run build`。核对 `dist/releases/v0.1.2.md` 和 `/#releases/v0.1.2`，确认发布说明只包含公开信息。`/data/index.json` 中的 `bench_version` 标识评测版本，`version` 继续用作静态资源指纹。
3. 提交并验证 Pages 部署，在题库和本站各自核准的提交上发布同名 GitHub Release。本站使用构建生成的 Markdown 作为说明。每次使用新标签，保留历史版本。

## 发布与复核

本仓库和 Git 历史均公开。只提交审阅过的公开材料。保留私有题库中的原题、内部标识、答案、运行日志、工作簿及密钥。网页中的文件解析在本机完成，[访问统计](public/visit-metrics.js) 仅在符合隐私设置时发送页面路径和来源主机名。详见[访问数据说明](https://metric.sec4.si/privacy)。

使用 Node.js 22 与 npm 本地复核。

```sh
npm ci
npm run validate
npm run build
npm run dev
```

本地预览地址为 http://127.0.0.1:4175/ 。修改数据后重启预览。`npm run build` 自动先执行 `npm test`。构建会检查完整性、配置一致性、模型唯一性及允许的字段，并按题号配对。发现错误时工作流停止，现有部署继续提供服务。修正 JSON 后重新提交即可。已经公开提交的内容仍在 Git 历史中。

- [scripts/catalog.mjs](scripts/catalog.mjs) 读取仓库中的 JSON，[public/schema.js](public/schema.js) 负责验证和规范化。
- [scripts/build.mjs](scripts/build.mjs) 用同一份数据生成首页、`/data/index.json`、`/data/tasks.json` 和 `/data/results/<文件名>.json`，并为前端资源添加版本号。`dist/` 是构建产物，不需要提交。
- GitHub Pages 仅发布 `dist/`，域名由 `public/CNAME` 指定。页面自托管字体与 JSZip，许可文本随站点发布。
