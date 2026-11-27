# Zero·Zero

<div align="center">

<img src="src/assets/zero-zero.png" width="96" alt="Zero·Zero" />

**接入自己的 API Key、可在多个兼容接入点间切换的开源 Android 客户端**

[![Build APK](https://github.com/CHengShan-deep/zero-zero/actions/workflows/build-apk.yml/badge.svg)](https://github.com/CHengShan-deep/zero-zero/actions/workflows/build-apk.yml)
[![License](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Android-11%2B-3DDC84.svg)](https://developer.android.com/about/versions/11)

</div>

> Zero·Zero 是第三方客户端，**与 DeepSeek 官方无关**。它不提供账号、不代理请求：
> 所有对话都由你在 App 内填写的 API Key 直接发往你选择的接入点。

名字来自早期调试返回手势时日志里的那句 `cancel 于 0.00`——手势明明到了，处理器却提前 `return`。
一个关于「零」的 bug，最后成了项目名。

## 功能

- **多接入点**：内置 DeepSeek 官方（Anthropic / OpenAI 兼容）、OpenCode Go，可新增自定义
  base URL、协议和 Key，接入点各自的 Key 优先。
- **对话**：流式输出、深度思考、联网搜索、图片 / 文档附件、语音输入与朗读，Markdown / LaTeX /
  Mermaid / 代码高亮。
- **会话管理**：本地历史、搜索、置顶、分组、多选、长按拖拽排序，导入 / 导出全部历史。
- **用量与成本**：按请求记录 token、缓存命中与费用，支持自定义价目表、今日 / 近 7 天统计。
- **原生体验**：系统预测性返回手势、状态栏配色、Android Keystore 加密保存 API Key。
- **可诊断**：内置环形诊断日志与错误浮层，出问题时可导出日志排查。

## 下载

前往 [Releases](https://github.com/CHengShan-deep/zero-zero/releases/latest) 下载最新 APK。

- 需要 Android 11（API 30）及以上。
- **包名是 `com.zero.zero.agent`**；如果之前装过旧包名 `io.github.silentreturn.app` 的版本，两者不是同一个应用：
  想保留旧数据，请先在旧版「设置 → 数据管理 → 导出所有历史对话」，装好新版后再导入。
- Release 中的 APK 若来自本仓库 CI 且已配置签名 secrets，可直接安装；否则为 unsigned，需要自行签名。

## 从源码构建

环境要求：

| 依赖 | 版本 |
| --- | --- |
| Node.js | 20+（CI 用 24） |
| pnpm | 11 |
| JDK | 17 |
| Android SDK | Platform 37、Build-Tools 37.0.0 |

```bash
pnpm install
pnpm build                 # 前端产物 -> dist/

cd android
./gradlew assembleRelease  # 会自动先跑 pnpm build
```

产物：`android/app/build/outputs/apk/release/app-release.apk`（未配置签名时为
`app-release-unsigned.apk`）。

### 本地签名（可选）

把 keystore（JKS / PKCS12 均可）放到 `android/app/`，然后创建
`android/keystore.properties`：

```properties
storeFile=release.p12
storePassword=你的密码
keyAlias=zero-zero
keyPassword=你的密码
```

这两个文件都已在 `.gitignore` 中，**不要提交**。没有签名材料时 Gradle 会跳过签名，
CI 仍然可以产出 unsigned APK。

### CI 签名

`.github/workflows/build-apk.yml` 在以下情况构建：

- 推送到 `main`（只改 Markdown 不会触发）；
- 在 Actions 页面手动 `Run workflow`，此时还会发布一个 `build-<run_number>` Release。

要产出可直接安装的 APK，在仓库 **Settings → Secrets and variables → Actions** 配置：

| Secret | 说明 |
| --- | --- |
| `KEYSTORE_B64` | keystore 文件的 base64（`base64 -w0 release.p12`） |
| `KEYSTORE_PASS` | storePassword / keyPassword |
| `KEY_ALIAS` | 密钥别名，缺省 `zero-zero` |

没有 `KEYSTORE_B64` 时会自动跳过签名，构建 unsigned APK，不会失败。
CI 使用仓库自带的 `GITHUB_TOKEN` 发布 Release，不需要额外的 PAT。

## 项目结构

```text
├── LICENSING.md              # 许可与版权（原创核心模块清单）
├── ARCHITECTURE.md           # 分层、依赖方向与核心边界
├── CONTRIBUTING.md           # 开发与提交约定
├── android/                  # Java 17 + WebView 壳（Keystore、录音、相册、外部浏览器）
│   └── app/src/main/java/com/zero/zero/agent/
├── src/
│   ├── app/                  # 布局、主题、预测性返回、品牌资源
│   ├── components/           # 会话、侧栏、设置、输入框、Markdown 等
│   ├── services/             # API 适配、存储、用量/计价、诊断
│   └── i18n/                 # 中英文案
├── tests/                    # jsdom 交互回归脚本
└── .github/workflows/        # GitHub Actions 构建与发布
```

## 测试

回归脚本在 jsdom 里加载 `dist/`，覆盖长按菜单、分组、设置页、语言持久化、拖拽排序等：

```bash
pnpm install
pnpm build
node tests/menu-check.mjs
node tests/groups-check.mjs
node tests/locale-check.mjs
node tests/settings-check.mjs
node tests/about-check.mjs
node tests/reorder-check.mjs
node tests/stress.mjs 400
```

更多说明见 [tests/README.md](tests/README.md)。

## 参与开发

构建、测试与提交约定见 [CONTRIBUTING.md](CONTRIBUTING.md)；分层和核心模块边界见 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 隐私

- 对话、附件、设置和用量记录默认只保存在本机（IndexedDB / localStorage）。
- API Key 由 Android Keystore 加密后保存，不写入日志，也不会进入仓库。
- 除了你配置的 API 服务商，App 不会把数据发往其他服务器；联网搜索由服务商侧完成。
- 仓库不包含签名文件、PAT、构建产物或内部计划文档。

## 致谢与许可

- 上游项目：[LiJiaHua1024/deepseek-app-replica](https://github.com/LiJiaHua1024/deepseek-app-replica)
  （GPL-3.0-or-later，本项目基线 `v0.3.0`）。
- 交互参考 DeepSeek 官方示例：[deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo)（MIT）。
- 本仓库整体以 **GPL-3.0-or-later** 分发（见 [LICENSE](LICENSE)）。界面与上游衍生部分的版权归上游作者；
  本项目新增的原创核心模块版权归本项目作者，当前随本仓库以 GPL 分发，作者保留未来另行许可的权利。
- 核心模块清单、混合文件与再许可边界见 [LICENSING.md](LICENSING.md)；模块隔离约定见 [ARCHITECTURE.md](ARCHITECTURE.md)。
- 分发修改版时请保留 GPL 许可、版权声明和本说明。

## 免责声明

本项目仅供学习与研究使用。请遵守所在地法律法规、DeepSeek 服务条款及你所使用接入点的规则。
因使用本项目产生的费用、数据或法律风险由使用者自行承担。
