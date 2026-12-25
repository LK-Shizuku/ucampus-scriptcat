# userscript 源码目录（ScriptCat 向导版）

本目录是 [UnipusAI-Helper](https://github.com/YSJohnson/UnipusAI-Helper) userscript 版的衍生源码；使用说明、安装步骤与首次配置向导介绍见上级目录的 [README.md](../README.md)。

## 本次改动集中在

- `src/ui/setupWizard.ts`：首次使用配置向导（新增）；
- `src/core/retryFeedback.ts`：低分重做时把上次答案与平台解析反馈给 AI（新增）；
- `src/solvers/orchestrator.ts`、`src/engine/runner.ts`：采集实际作答并从得分异常到重做 prompt 的透传；
- `src/index.ts`：在顶层窗口接入向导、注册菜单、页面卸载时销毁；
- `tests/setupWizard.test.ts`：向导单元测试（新增）；
- `tests/retryFeedback.test.ts`：重做反馈单元测试（新增）；
- `tests/bundle_smoke.test.ts`：菜单数量断言更新为 7 个；
- `scripts/build.mjs`：改名、增加 `https://unipus.cn/*`、移除自动更新地址。

其余 `src/api`、`src/browser`、`src/core`、`src/engine`、`src/solvers` 等为上游实现，版权与许可见上级 [NOTICE.md](../NOTICE.md) 与 [LICENSE](../LICENSE)。

## 生成产物

```powershell
pnpm install
pnpm build
```

产物写到上级 `dist/`：

- `unipus-ai-helper.user.js`：压缩版，安装用；
- `unipus-ai-helper.readable.user.js`：未压缩版，审查用。

## 验证

```powershell
pnpm typecheck
pnpm test
```

当前基线：12 个测试文件、797 个测试全部通过。`bundle_smoke.test.ts` 直接执行 `dist/unipus-ai-helper.user.js`，改动源码后请先 `pnpm build` 再跑测试。

## 向导预览

上级目录的 `preview/index.html` 是纯本地静态预览（不进入正式 `.user.js`）。重新生成 `preview/preview.js` 可用项目内的 esbuild 打包 `preview/preview.ts`，完整效果见 [docs/setup-wizard.png](../docs/setup-wizard.png)。
