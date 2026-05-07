# App Store Connect 多语言批量更新

这个目录里有一份零依赖 Node.js 脚本，用来批量同步 App Store Connect 的本地化元数据。

## 1. 准备环境变量

```bash
export ASC_ISSUER_ID="你的 Issuer ID"
export ASC_KEY_ID="你的 Key ID"
export ASC_PRIVATE_KEY_PATH="/绝对路径/AuthKey_XXXXXX.p8"
export ASC_BUNDLE_ID="你的 bundle id"
export ASC_VERSION_STRING="1.5.0"
```

说明：

- `ASC_ISSUER_ID`: Team Key 对应的 Issuer ID
- `ASC_KEY_ID`: App Store Connect API Key ID
- `ASC_PRIVATE_KEY_PATH`: 你下载的 `.p8` 私钥绝对路径
- `ASC_BUNDLE_ID`: 例如 `com.example.app`
- `ASC_VERSION_STRING`: 你当前要编辑的 App Store 版本号

## 2. 编辑本地化文件

复制示例文件并填写真实内容：

```bash
cp localizations.sample.json localizations.json
```

每个 locale 都是一组元数据，例如：

- `en-US`
- `zh-Hans`
- `zh-Hant`
- `ja`
- `de-DE`
- `fr-FR`

脚本会处理两类资源：

- `appInfoLocalizations`
  - `name`
  - `subtitle`
  - `privacyPolicyUrl`
- `appStoreVersionLocalizations`
  - `description`
  - `keywords`
  - `promotionalText`
  - `supportUrl`
  - `marketingUrl`
  - `whatsNew`

## 3. 先 dry-run

```bash
node asc-sync-localizations.mjs --file localizations.json --dry-run
```

这一步不会真正提交，只会打印准备创建或更新哪些语言。

## 4. 正式提交

```bash
node asc-sync-localizations.mjs --file localizations.json
```

## 5. 常见问题

### 版本找不到

确认 `ASC_VERSION_STRING` 是否和 App Store Connect 里的版本号完全一致，例如 `1.5.0`。

### 某些字段报不可编辑

Apple 只允许在可编辑状态下修改部分元数据。常见可编辑状态包括：

- Prepare for Submission
- Developer Rejected
- Metadata Rejected

### locale 写什么

要用 Apple 的 locale shortcodes，例如：

- `en-US`
- `en-GB`
- `zh-Hans`
- `zh-Hant`
- `ja`
- `fr-FR`

参考官方文档：

- https://developer.apple.com/help/app-store-connect/reference/app-information/app-store-localizations/
