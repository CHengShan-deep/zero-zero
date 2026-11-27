# 参与开发

欢迎提交 Issue 和 Pull Request。这个项目是 GPL-3.0-or-later 的衍生作品，
同时保留原创核心模块的版权与再许可权利，提交前请先读 [LICENSING.md](LICENSING.md)
和 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 环境

- Node.js 20+（CI 用 24）
- pnpm 11
- JDK 17、Android SDK Platform 37（只有编 APK 时需要）

## 本地检查

    pnpm install
    pnpm build
    pnpm lint
    node tests/menu-check.mjs

更多 jsdom 回归见 [tests/README.md](tests/README.md)。

## 提交约定

- 一个提交只做一件事，信息写清“改了什么、为什么”。
- 新功能按 ARCHITECTURE.md 的分层放置：原创业务逻辑进 **src/core/**，
  界面层只通过 **src/core/public.ts** 调用。
- 不要在组件里堆业务逻辑，也不要把上游 GPL 代码复制进核心目录。
- 不提交密钥、keystore、PAT、APK、内部计划或用户数据。
- 修改核心模块清单时，同步更新 LICENSING.md。

## 贡献许可

除非另有书面约定，你提交的代码按 GPL-3.0-or-later 授权给本项目分发，
你保留自己贡献的版权。若希望保留某个模块的独立许可，请先开 Issue 沟通。

## 问题反馈

请附上版本号、设备/Android 版本、复现步骤和相关日志。
日志里可能包含路径或对话片段，提交前请自行脱敏，不要粘贴 API Key。
