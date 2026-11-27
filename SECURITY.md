# 安全说明

## 报告问题

如果你发现安全漏洞，请不要先公开 Issue。可以通过 GitHub 的
「Security → Report a vulnerability」私下报告，或在仓库 Issues 中只描述影响范围、
等待维护者联系。请附上复现步骤、影响版本和必要的日志（不要包含 API Key、聊天内容）。

## 凭据

本仓库不包含任何签名密钥、PAT、API Key 或真实用户数据。发布用的 keystore 只保存在
维护者本地和 GitHub Actions Secrets 中。若发现仓库中出现凭据，请立即按上面的方式报告。

## 范围

- App 不代理请求，所有对话由用户配置的 API Key 直连服务商。
- API Key 使用 Android Keystore 加密保存。
- 对话与附件默认只保存在本机。
