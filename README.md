# asc-localize

Batch sync app store multi-language metadata for both **iOS (App Store Connect)** and **Android (Google Play Console)**.

## Features

- **Interactive mode** — guided setup and update wizard
- **Zero runtime dependencies**
- **Character limit validation** — catches over-length text before API submission
- **Separate content files** — fixed metadata vs. version-specific release notes
- **Per-locale error handling** — one failure doesn't block others
- **Dry-run mode** — safe preview before applying
- **Single CLI** for both iOS and Android

## Install

```bash
git clone https://github.com/tianyuan4job-create/asc-localize.git
cd asc-localize
npm link
```

Requires Node.js 18+.

## Quick Start (Interactive)

```bash
asc-localize --interactive
```

The first time you run it, you'll be guided through credential setup. Your credentials are saved to `~/.config/asc-localize/config.json` so you don't need to re-enter them.

To re-run the setup wizard:

```bash
asc-localize --setup
```

## Content Files

### Store Metadata (`store-metadata.json`)

Fixed fields that don't change often:

```json
{
  "en-US": {
    "name": "MyApp",
    "subtitle": "Voice Changer & TTS",
    "shortDescription": "The ultimate AI voice studio...",
    "fullDescription": "Your voice, reimagined..."
  },
  "de-DE": {
    "name": "MyApp",
    "subtitle": "Stimmwandler & TTS",
    "shortDescription": "Das ultimative KI-Sprachstudio...",
    "fullDescription": "Deine Stimme, neu erfunden..."
  }
}
```

### What's New (`whats-new.json`)

Version-specific release notes:

```json
{
  "en-US": { "whatsNew": "Bug fixes and performance improvements." },
  "de-DE": { "whatsNew": "Fehlerbehebungen und Leistungsverbesserungen." }
}
```

## Character Limits

| Field | iOS | Android | Limit |
|---|---|---|---|
| App name / title | `name` | `title` | 30 |
| Subtitle | `subtitle` | — | 30 |
| Short description | — | `shortDescription` | 80 |
| Full description | `description` | `fullDescription` | 4000 |
| What's new | `whatsNew` | — | 4000 |

Validation runs **before** any API calls. If any text exceeds the limit, the CLI exits with a clear error so you can fix it first.

## Field Mapping

| Your JSON | iOS (ASC) | Android (Google Play) |
|---|---|---|
| `name` | `name` | `title` |
| `subtitle` | `subtitle` | `shortDescription` |
| `description` | `description` | `fullDescription` |
| `whatsNew` | `whatsNew` | — |
| `video` | — | `video` |

## Non-Interactive CLI Usage

For CI/CD or automation, use flags:

```bash
# Interactive mode
asc-localize --interactive

# Setup wizard
asc-localize --setup

# List existing iOS localizations
asc-localize --platform ios --list-existing --json

# Dry-run iOS
asc-localize --platform ios --file store-metadata.json --dry-run

# Dry-run Android
asc-localize --platform android --file store-metadata.json --dry-run

# Update both platforms
asc-localize --platform both --file store-metadata.json --dry-run

# Apply iOS only (skip name/subtitle)
asc-localize --platform ios --file store-metadata.json --skip-name

# Update only description
asc-localize --platform ios --file store-metadata.json --skip-name --skip-whats-new

# Output JSON for AI integration
asc-localize --platform both --file store-metadata.json --json
```

### Options

| Flag | Description |
|---|---|
| `-p, --platform <name>` | `ios`, `android`, or `both` (default: `ios`) |
| `-f, --file <path>` | Path to JSON file |
| `-d, --dry-run` | Preview without applying |
| `--interactive` | Run interactive wizard |
| `--setup` | Re-run credential setup |
| `--list-existing` | List current ASC localizations (iOS only) |
| `--json` | Output JSON |
| `--skip-name` | Skip name/title update |
| `--skip-subtitle` | Skip subtitle update |
| `--skip-description` | Skip description update |
| `--skip-whats-new` | Skip what's new update |
| `-h, --help` | Show help |

## Environment Variables

If you prefer `.env` over the config file, create one in your working directory:

### iOS (App Store Connect)

```bash
ASC_ISSUER_ID="your-issuer-id"
ASC_KEY_ID="your-key-id"
ASC_PRIVATE_KEY_PATH="/absolute/path/to/AuthKey_XXXXXX.p8"
ASC_BUNDLE_ID="com.example.app"
ASC_VERSION_STRING="1.5.0"
```

### Android (Google Play)

```bash
GP_SERVICE_ACCOUNT_JSON_PATH="/absolute/path/to/service-account.json"
GP_PACKAGE_NAME="com.example.app"
```

**Priority:** `.env` in cwd > `~/.config/asc-localize/config.json` > interactive prompt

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
  localizations: { 'en-US': { title: '...', description: '...' } },
  dryRun: false,
});
```

## Notes

- iOS `name` / `subtitle` can only be modified when the app is in specific states (e.g., Developer Rejected, Metadata Rejected). In "Prepare for Submission", only `description` and `whatsNew` are reliably editable.
- Google Play uses an "edit session" — all changes are committed atomically after all locales are updated.
- Android does not have a "what's new" field in store listings. Use Google Play Console for release notes.
