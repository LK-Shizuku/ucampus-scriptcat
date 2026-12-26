# 来源声明与上游署名

> **U校园智能助手（ScriptCat 向导版）是基于开源项目 UnipusAI-Helper 改造的衍生作品，不是从零原创。**
> 视频/音频处理、题型解析与作答执行、course-v2/v3 播放器适配、悬浮工作台与大部分测试均来自上游；本仓库只在此基础上做了向导、重做反馈、逐题批改、完整题干、得分识别、防风控等待、自动复核等改造。

## 上游项目

- 项目：**UnipusAI-Helper**（U校园 AI 版自动化学习辅助工具）
- 仓库：<https://github.com/YSJohnson/UnipusAI-Helper>
- 作者：YSJohnson 及上游贡献者
- 贡献者列表：<https://github.com/YSJohnson/UnipusAI-Helper/graphs/contributors>
- 上游许可与发布：<https://github.com/YSJohnson/UnipusAI-Helper/blob/main/LICENSE>
- 取用版本：`main` 分支，提交 `d9206164d31f94c47d36874fbf39b06a6193959d`（2026-12-21），对应已发布版本 `userscript-v1.0.0-rc.1`
- 许可证：**GNU Affero General Public License v3.0 or later**（AGPL-3.0-or-later），完整文本见本目录 `LICENSE`

本目录中的 `userscript/src`（除下述新增/修改文件外）、`userscript/tests`（除新增测试与少量更新外）、`CHANGELOG.md`、`website/public/favicon.svg` 等来自上述上游项目。上游项目的版权归其作者及贡献者所有。

## 本版本新增 / 修改

1. **新增 `userscript/src/ui/setupWizard.ts`**：首次使用弹窗配置向导，包含服务商预设、AI 地址 / Token / 模型、自动抓取或手动填写 U校园 Token、自动提交开关、视频倍速、接口连通性测试、保存后自动扫描目录，以及 Shadow DOM 隔离样式。
2. **`userscript/src/index.ts`**：在顶层窗口创建并注册向导，首次无配置时自动弹出；从页面卸载时释放向导。
3. **`userscript/scripts/build.mjs`**：脚本名称、命名空间和描述改为“U校园智能助手（ScriptCat 向导版）”；增加 `https://unipus.cn/*` 匹配；**移除 `@downloadURL` / `@updateURL`**，防止自动更新回上游原版覆盖向导功能。
4. **`userscript/package.json` / `package-lock.json`**：更新衍生版本名称与版本号为 `1.0.0-scriptcat.6`。
5. **`bundle_smoke.test.ts`**：菜单数量断言由 6 改为 7，加入配置向导菜单。
6. **新增 `preview/`、`docs/setup-wizard.png`、`README.md`、`NOTICE.md`**：本地预览、文档与署名。
7. 向导保存时设置 `answer_api_enabled: false`，使做题默认完全走用户接入的 AI；用户可在工作台设置中重新开启。
8. **新增 `userscript/src/core/retryFeedback.ts`**：低分重做反馈模块。编排器（`solvers/orchestrator.ts`）记录本次实际写入的每题答案及题号/题型/题干摘要；`engine/runner.ts` 在得分低于阈值时把上次答案、平台解析、目标分数拼成重做反馈并写入 `activeTaskRetryHint`，跨页带入下一次作答 prompt；多次重做时保留更早一次的错误答案（总长有上限），并在 v2/v3/单元测试/跨域 iframe 桥接链路中传递 `attemptAnswers`。
9. **新增 `userscript/tests/retryFeedback.test.ts`**，并扩展 v2/v3/runner 既有测试，覆盖“低分 → 上次答案进入重做 prompt → 第三次重做带上更早错误答案”的完整链路。
10. **`userscript/src/ui/setupWizard.ts`**：向导改为按需挂载（初始化时不创建 DOM），补充 `:host([hidden])` 显式隐藏样式；向导完成后写入 GM 存储、localStorage 与 `.unipus.cn` Cookie 三重完成标记，避免跨子域跳转时闪现首次配置界面。
11. **`userscript/src/browser/domUtils.ts`** 与 **`solvers/orchestrator.ts`**：修复 v3 原始分（如 10/10、满分 10 分）被当作百分制低分导致满分题反复重做的问题；支持比例、百分号、满分文字/属性折算，孤立裸分不误触发重做；首次读分偏低时在题组作用域内最多复读 6 次（350ms 间隔）后再判定。
12. **`userscript/tests/setupWizard.test.ts` / `browser_bootstrap_and_dom.test.ts`**：新增防闪现与分数折算回归测试。
13. **风控等待（v1.0.0-scriptcat.4）**：新增配置字段 `task_interval_seconds`（默认 30 秒，范围 0–600）；runner 在“还有下一项任务”时按 0.8–1.3 倍随机等待再继续，低分重做前按 1.5 倍等待；等待期间状态为「等待冷却」，支持立刻停止；首次向导与工作台设置页均可调整；`tests/ui_and_runner.test.ts` 增加等待区间与配置边界测试。
14. **完整题干与逐题纠错（v1.0.0-scriptcat.5）**：
    - 新增 `userscript/src/browser/attemptReview.ts`：从提交后的批改/解析 DOM 中读取逐题“正确/错误”状态与平台正确答案，并把结果写回 `attemptAnswers`（v2、v3、单元测试链路均已接入）；
    - `core/retryFeedback.ts`：反馈行增加【平台判定：错误/正确】与“平台正确答案”，并明确要求 AI 保持正确题不变、只改错题；
    - `solvers/v3Parser.ts` / `solvers/v2Parser.ts` / `api/aiClient.ts`：移除题干 4000/6000 字截断、选词填空 1800 字段落截断与多段全文只取首行的问题；阅读材料、长题干与上下文完整发送；v2 重做时也会重新注入当前页面的阅读材料（不再因 retryHint 跳过）。
    - 新增 `tests/attemptReview.test.ts` 并扩展 v2/v3/retryFeedback 测试。
15. **自动复核与低温采样（v1.0.0-scriptcat.6）**：
    - 新增配置 `answer_review_pass`（默认开启）：`api/aiClient.ts` 在第一次回答后追加一轮独立复核请求，只把复核后的最终答案写入对话历史；复核失败沿用第一次答案；
    - 默认 `temperature` 从 0.3 调整为 0.1，并对旧配置做一次性迁移（仅迁移仍为 0.3 的配置）；
    - 首次向导与工作台「更多模型参数」新增「AI 自动复核」开关；
    - 新增 `tests/aiReview.test.ts` 覆盖复核成功、关闭、异常回退与温度迁移。
16. **修复脚本内 GitHub 入口（v1.0.0-scriptcat.7）**：
    - `scripts/build.mjs`：`@homepageURL` / `@supportURL` 从上游仓库改为本仓库 `https://github.com/LK-Shizuku/ucampus-scriptcat`；
    - `src/ui/workbench.ts`：工作台标题旁的 GitHub 徽标 `REPO_URL` 指向本仓库，品牌标题由 `UnipusAI-Helper` 改为 `U校园智能助手`；
    - `scripts/extract-release-notes.mjs` 的仓库地址同步改为本仓库；
    - `@namespace` 继续保留上游标识，避免已安装用户脚本管理器的配置 / Token 存储键变化导致丢失；`@author`、`@license` 与 README / NOTICE 继续保留上游署名。
17. **v3 多板块与嵌套分板块（v1.0.0-scriptcat.8）**：
    - `browser/navigator.ts`：`PublishTaskScope.captureTask` 会用扫描到的任务名在锚点前找回真正的任务标题并重建范围，覆盖同一任务下的多个板块；支持 `div[data-lexical-node-type="heading"]` 标题；
    - `engine/runner.ts`：v3 批量范围改用 `captureTask`，并放宽任务名校验以兼容标题包含任务名的情况；
    - `solvers/orchestrator.ts`：新增任务范围内折叠板块/分板块的递归展开（支持未挂载内容、`collapsible-block`、父容器 `height:0 + overflow:hidden` 裁剪、嵌套分板块），滚动触发懒加载并补充新材料上下文；
    - 新增 `captureTask` 与多板块/嵌套分板块回归测试。
18. **新图标（v1.0.0-scriptcat.9）**：
    - 重绘 `website/public/favicon.svg` 与博客项目页 `logo.svg`：蓝紫渐变圆角底 + 白色 U + 金色星芒；
    - 脚本 `@icon` 随构建更新，脚本猫/篡改猴中的图标同步更换；
    - 工作台品牌图标与首次配置向导左上角 logo 改为同一新图标。

## 许可证与源码

本项目作为上游的衍生作品，整体继续以 **AGPL-3.0-or-later** 授权。分发本脚本的修改版时，请保留 `LICENSE`、`NOTICE.md` 与源码，并向接收者提供对应源码。
