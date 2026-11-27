# 架构与模块边界

本文件记录 Zero·Zero 的分层、依赖方向、核心模块与隔离约定。
它既是开发文档，也是“原创核心代码与界面/上游代码相互独立”的工程证据。

## 1. 目标分层

```mermaid
flowchart LR
  UI[界面层 components / app / i18n] -->|当前：直接 import| CORE[原创核心 providers / pricing / api adapter]
  UI -.->|目标：只经门面| FACADE[src/core/public.ts]
  FACADE -.-> CORE
  CORE --> INFRA[上游基础设施 api/client / types / chat/db]
  CORE -->|JSON 桥| NATIVE[Android WebView 壳]
```

原则：

- **界面层**可以依赖核心层，核心层不反向依赖界面层。
- 核心层通过**公开门面**暴露能力；界面层不直接 import 核心目录内部文件。
- 原生能力通过 **WebView JSON 桥**通信，不共享 Java/JS 对象。
- 上游基础设施（HTTP 客户端、数据库、类型）属于 GPL 衍生部分，核心层只能调用，不能反向吞并。

## 2. 模块与许可

| 层 | 目录/文件 | 许可与归属 |
| --- | --- | --- |
| 界面层 | src/components/**、src/app/**、src/i18n/** | GPL-3.0-or-later，上游衍生 |
| 原创核心 | src/services/providers.ts、api/chat.ts、api/openai.ts、pricing.ts、balance.ts、models.ts、diagnostics.ts、storage/kv.ts | 版权归作者；当前随仓库以 GPL 分发 |
| 原生桥 | android/.../BackProgress.java | 版权归作者；当前随仓库以 GPL 分发 |
| 上游基础设施 | src/services/api/client.ts、types.ts、sse.ts、src/services/chat/** | GPL-3.0-or-later |
| Android 壳 | MainActivity、Keystore、录音、相册、浏览器 | GPL-3.0-or-later，上游衍生 |

完整版权与再许可说明见 [LICENSING.md](LICENSING.md)。

## 3. 当前依赖审计（2026-11-27）

现状是**文件级分离，尚未形成门面隔离**：

- 界面直接 import 核心模块。例如 **AndroidSettings.tsx** 直接引用 providers、pricing、balance、models。
- 核心模块依赖上游内部实现：
  - providers.ts、pricing.ts、diagnostics.ts → storage/kv.ts
  - balance.ts、models.ts、api/chat.ts、api/openai.ts → api/client.ts
  - storage/kv.ts → chat/db.ts
  - diagnostics.ts → app/android.ts
- 原生与网页通过 window.Android* 方法通信，参数是 JSON 字符串，没有直接对象共享。
- 存在模块级可变状态：kv.ts 的内存缓存与写入队列、providers 的当前接入点、Zustand 会话 store。
- 没有独立进程、Worker 或网络边界；所有逻辑运行在同一个 WebView 里。

结论：核心代码在目录和文件上已经分开，但还不是“可独立替换的单元”。
这不会影响当前 GPL 分发，但会削弱未来主张独立作品时的证据强度。

## 4. 后续新增内容的硬性约定

从本文件生效起，新增的原创业务逻辑必须：

1. 放在 **src/core/<feature>/** 下（该目录尚未创建，首个核心功能时创建）。
2. 只通过 **src/core/public.ts** 暴露；界面层不得 import src/core 内部文件。
3. 跨边界只传**普通 DTO**（字符串、数字、数组、只读对象），不传类实例、闭包、可变全局对象。
4. 不复制上游 GPL 代码进 src/core；确需改编时，在文件头标注来源与 GPL，并放入混合文件清单。
5. 原生能力只通过文档化的 JSON 桥调用；新增桥方法要同时更新本文件。
6. 为边界写测试：至少覆盖公开门面的输入/输出，不依赖界面组件。
7. 每个功能单独提交，提交信息写清“改了什么、为什么”，便于形成时间证据。

现有核心模块按第 7 节逐步迁移，不在一次提交里大搬家。

## 5. 证据保留

- **LICENSING.md** 记录文件级归属与首次实现时间。
- 本文件记录分层、依赖方向与边界变更。
- 开发期的完整提交历史由维护者本地归档（公开仓库为开源初始化后的历史）。
- 发布版本打 tag；Release 说明对应版本与构建号。
- 仓库不包含密钥、PAT、内部计划或用户数据。

## 6. 新功能检查清单

- [ ] 业务逻辑在 src/core/**，没有写进组件
- [ ] 只通过 src/core/public.ts 暴露
- [ ] 跨边界只有 DTO，没有共享可变对象
- [ ] 原生调用走 JSON 桥，并更新本文档
- [ ] 有对应测试，且不依赖真实界面
- [ ] 没有把上游 GPL 代码复制进核心
- [ ] 更新 LICENSING.md（若新增核心文件）
- [ ] 单独提交，信息可追溯

## 7. 迁移路线

1. **现在**：新增功能按第 4 节执行，先建立 src/core/public.ts。
2. **下一步**：把 providers、pricing、balance、models 收到门面后，界面只依赖门面。
3. **之后**：把 storage/kv、diagnostics 通过接口注入，去掉核心对 app/android.ts 的直接依赖。
4. **最后**：加 import 边界检查（oxlint no-restricted-imports 或脚本）到 CI。
