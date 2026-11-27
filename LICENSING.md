# 许可与版权说明

Zero·Zero 是基于 GPL-3.0-or-later 上游项目的衍生作品，同时包含本项目作者新增的原创模块。
本文件说明各部分的权利归属、当前许可与后续边界，供维护、再许可和争议举证使用。

**这不是法律意见。** 涉及商业使用、再许可或诉讼时，请咨询专业律师。
本文件也不改变、不能改变任何已发布版本依 GPL-3.0-or-later 已经授予用户的权利。

## 1. 当前整体分发方式

本仓库当前整体以 **GPL-3.0-or-later** 分发（见 [LICENSE](LICENSE)）。
这是对“本仓库这个组合作品”的分发许可，不改变各文件原有的版权归属。

- 上游衍生部分（第 2 节）：版权归上游作者，按 GPL-3.0-or-later 使用。
- 原创核心模块（第 3 节）：**版权归本项目作者所有**；当前随本仓库以 GPL-3.0-or-later 分发，
  作者保留未来对其另行许可（包括商业许可）的权利。
- 混合文件（第 4 节）：含上游代码与本项目修改，整体按 GPL-3.0-or-later 分发。

除第 3 节明确列出的文件外，本项目新增的界面、品牌、手势工具、测试和脚本也默认随仓库按
GPL-3.0-or-later 分发，不作为“核心模块”主张单独许可。

## 2. 上游衍生部分（GPL-3.0-or-later）

基线：**LiJiaHua1024/deepseek-app-replica v0.3.0**（GPL-3.0-or-later）；
交互参考 **deepseek-ai/chat-demo**（MIT）。

主要包括但不限于：

- **src/components/**：会话、侧栏、设置、输入框、Markdown 等界面组件
- **src/app/**：布局、主题、Android 适配、预测性返回（第 3 节列出的文件除外）
- **src/i18n/**：中英文案
- **src/services/chat/**、**src/services/api/client.ts**、**types.ts**、**sse.ts** 等上游基础设施
- **android/**：WebView 壳、Keystore、录音、相册、外部浏览器（BackProgress.java 除外）
- **src/assets/**：项目原有图标与静态资源

这些部分的版权归上游作者；本项目仅依 GPL-3.0-or-later 使用和修改。

## 3. 原创核心模块（版权归本项目作者）

以下文件由本项目作者以上游 v0.3.0 为基线新增实现。版权归 **CHengShan-deep** 所有：

| 文件 | 作用 | 首次实现 |
| --- | --- | --- |
| src/services/providers.ts | 接入点注册、选择与配置 | 2026-11-20 |
| src/services/api/chat.ts | 按协议路由流式请求 | 2026-11-20 |
| src/services/api/openai.ts | OpenAI 兼容 SSE 适配器 | 2026-11-20 |
| src/services/pricing.ts | 价目表与成本估算 | 2026-11-20 |
| src/services/balance.ts | 账户余额查询 | 2026-11-20 |
| src/services/models.ts | 模型列表拉取 | 2026-11-20 |
| src/services/diagnostics.ts | 环形诊断日志 | 2026-11-19 |
| src/services/storage/kv.ts | 应用键值存储适配层 | 2026-11-20 |
| android/app/src/main/java/com/zero/zero/agent/BackProgress.java | 预测性返回进度桥 | 2026-11-19 |

作者声明：

- 上述模块的著作权归作者所有，不因随本仓库以 GPL 分发而转移。
- 对已经发布的版本，用户仍享有 GPL-3.0-or-later 授予的全部权利。
- 作者保留在未来版本中对上述原创模块采用其他许可（含商业许可）的权利；
  届时以新版本中的声明为准，已发布版本不受影响。

## 4. 混合文件（GPL-3.0-or-later）

以下文件在上游文件基础上做了实质性修改，属于混合/衍生文件，整体按 GPL-3.0-or-later 分发：

- src/services/usage.ts
- src/app/predictiveBack.ts
- src/services/settings.ts
- src/services/api/client.ts
- src/services/api/types.ts
- src/services/chat/db.ts
- src/services/chat/store.ts
- src/components/settings/AndroidSettings.tsx
- android/app/src/main/java/com/zero/zero/agent/MainActivity.java
- 其他未在第 3 节列出的修改文件（完整清单以文件级对比为准）

这些文件中由本项目新增的修改同样受作者版权保护；但为避免混淆，项目不对这些整文件
主张单独的再许可。

## 5. 贡献

除非另有书面约定，向本仓库提交的贡献按 GPL-3.0-or-later 授权给本项目分发，
贡献者保留其贡献的版权。

如果你希望某个模块保留独立许可，请先与维护者沟通，并把新代码放在
**src/core/** 边界内（见 [ARCHITECTURE.md](ARCHITECTURE.md)），不要在混合文件里堆叠核心逻辑。

## 6. 第三方与商标

DeepSeek、OpenAI、OpenCode 等名称与商标归其各自权利人。本项目与 DeepSeek 官方无关。

## 7. 联系

商业许可、再许可或版权事项，请通过仓库 Issues 联系维护者。
不要在公开 Issue 中粘贴 API Key、keystore 或用户数据。

---

## English summary

Zero·Zero is a derivative of a GPL-3.0-or-later project and is distributed as a whole under
GPL-3.0-or-later. Copyright in the original core modules listed in Section 3 remains with the
project author; those modules are currently distributed under the GPL as part of this repository,
and the author reserves the right to license them separately in future versions. This notice does
not alter the rights already granted for any released version, and it is not legal advice.
