# jsdom 交互回归

这些脚本在 jsdom 里加载 `dist/`，模拟长按、分组、设置页、虚拟化等交互。
依赖 `jsdom` 与 `fake-indexeddb`（已在 devDependencies 中）。

```bash
pnpm install
pnpm build          # 先生成 dist/

node tests/menu-check.mjs
node tests/groups-check.mjs
node tests/locale-check.mjs
node tests/settings-check.mjs
node tests/about-check.mjs
node tests/reorder-check.mjs
node tests/stress.mjs 400
```

默认读取仓库根目录下的 `dist/`；需要换目录时用环境变量：

```bash
ZEROZERO_DIST=/path/to/dist node tests/menu-check.mjs
```

## 已知限制

- jsdom 不执行 `<script>`，React.lazy 的异步 chunk（`static/js/async/*.js`）拉不到会报 timeout；
  脚本会忽略这类错误。要覆盖异步页面，需要给 jsdom 配一个把
  `appassets.androidplatform.net` 映射到 `dist/` 的 ResourceLoader 并开启 `runScripts: 'dangerously'`。
- 长按 / 新入口要派发 `pointerdown`，不是 `click`。
- 这些脚本是开发期回归工具，不在 CI 中运行。
