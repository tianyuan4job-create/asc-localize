# asc-localize

Batch sync app store multi-language metadata for both **iOS (App Store Connect)** and **Android (Google Play Console)**.

## Install

```bash
git clone https://github.com/tianyuan4job-create/asc-localize.git
cd asc-localize
npm link
```

Requires Node.js 18+.

## Setup

### iOS (App Store Connect)

1. Download your App Store Connect API private key (`.p8`) from [App Store Connect](https://appstoreconnect.apple.com/access/api).
2. Add to `.env`:

```bash
ASC_ISSUER_ID="your-issuer-id"
ASC_KEY_ID="your-key-id"
ASC_PRIVATE_KEY_PATH="/absolute/path/to/AuthKey_XXXXXX.p8"
ASC_BUNDLE_ID="com.example.app"
ASC_VERSION_STRING="1.5.0"
```

### Android (Google Play)

1. Create a Service Account in [Google Cloud Console](https://console.cloud.google.com/iam-admin/serviceaccounts) and download the JSON key.
2. Grant the service account **Admin** access in [Google Play Console](https://play.google.com/console) → Users and permissions.
3. Add to `.env`:

```bash
GP_SERVICE_ACCOUNT_JSON_PATH="/absolute/path/to/service-account.json"
GP_PACKAGE_NAME="com.example.app"
```

### Localizations JSON

Prepare your `localizations.json` (see `localizations.sample.json` for format).

**Field mapping:**

| Your JSON | iOS (ASC) | Android (Google Play) |
|---|---|---|
| `name` | `name` | `title` |
| `subtitle` | `subtitle` | `shortDescription` |
| `description` | `description` | `fullDescription` |
| `whatsNew` | `whatsNew` | — |
| `video` | — | `video` |

## CLI Usage

```bash
# List existing iOS localizations
asc-localize --platform ios --list-existing --json

# Dry-run iOS
asc-localize --platform ios --file localizations.json --dry-run

# Dry-run Android
asc-localize --platform android --file localizations.json --dry-run

# Update both platforms
asc-localize --platform both --file localizations.json --dry-run

# Apply iOS only (skip name/subtitle)
asc-localize --platform ios --file localizations.json --skip-name

# Output JSON for AI integration
asc-localize --platform both --file localizations.json --json
```

## Programmatic API

```javascript
import { sync, syncGooglePlay } from 'asc-localize';

// iOS
const iosResult = await sync({
  issuerId, keyId, privateKeyPem,
  bundleId, versionString,
  localizations: { 'en-US': { description: '...', whatsNew: '...' } },
  dryRun: false,
});

// Android
const androidResult = await syncGooglePlay({
  serviceAccountJson,
  packageName: 'com.example.app',
  localizations: { 'en-US': { name: '...', description: '...' } },
  dryRun: false,
});
```

## Features

- Zero runtime dependencies
- Per-locale error handling (one failure doesn't block others)
- Dry-run mode for safe previews
- JSON output for AI/tool integration
- Granular skip flags (`--skip-name`, `--skip-description`, `--skip-whats-new`)
- Supports `.env` file for configuration
- Single CLI for both iOS and Android

## Notes

- iOS `name` / `subtitle` can only be modified when the app is in specific states (e.g., Developer Rejected, Metadata Rejected). In "Prepare for Submission", only `description` and `whatsNew` are reliably editable.
- Google Play uses an "edit session" — all changes are committed atomically after all locales are updated.
