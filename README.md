# asc-localize

Batch sync App Store Connect multi-language metadata via CLI or programmatic API.

## Install

```bash
git clone https://github.com/YOUR_ORG/asc-localize.git
cd asc-localize
npm link
```

Requires Node.js 18+.

## Setup

1. Download your App Store Connect API private key (`.p8`) from [App Store Connect](https://appstoreconnect.apple.com/access/api).
2. Create a `.env` file in the project root:

```bash
ASC_ISSUER_ID="your-issuer-id"
ASC_KEY_ID="your-key-id"
ASC_PRIVATE_KEY_PATH="/absolute/path/to/AuthKey_XXXXXX.p8"
ASC_BUNDLE_ID="com.example.app"
ASC_VERSION_STRING="1.5.0"
```

3. Prepare your `localizations.json` (see `localizations.sample.json` for format).

## CLI Usage

```bash
# List existing localizations
asc-localize --list-existing --json

# Dry-run (preview changes)
asc-localize --file localizations.json --dry-run

# Apply updates
asc-localize --file localizations.json

# Update only descriptions (skip name/subtitle/whatsNew)
asc-localize --file localizations.json --skip-name --skip-whats-new

# Output JSON for AI integration
asc-localize --file localizations.json --json
```

## Programmatic API

```javascript
import { sync } from 'asc-localize';

const result = await sync({
  issuerId: process.env.ASC_ISSUER_ID,
  keyId: process.env.ASC_KEY_ID,
  privateKeyPem: fs.readFileSync(process.env.ASC_PRIVATE_KEY_PATH, 'utf8'),
  bundleId: 'com.example.app',
  versionString: '1.5.0',
  localizations: {
    'en-US': {
      description: 'Your app description...',
      whatsNew: 'Bug fixes and improvements.'
    },
    'zh-Hans': {
      description: '中文描述...',
      whatsNew: '修复了一些问题。'
    }
  },
  dryRun: false,
  skipName: true,
  skipWhatsNew: false,
  onProgress: (entry) => console.log(entry.locale, entry.status)
});

console.log(result.results);
```

## Features

- Zero runtime dependencies
- Per-locale error handling (one failure doesn't block others)
- Dry-run mode for safe previews
- JSON output for AI/tool integration
- Granular skip flags (`--skip-name`, `--skip-description`, `--skip-whats-new`)
- Supports `.env` file for configuration

## Notes

- `name` / `subtitle` can only be modified when the app is in specific states (e.g., Developer Rejected, Metadata Rejected). In "Prepare for Submission", only `description` and `whatsNew` are reliably editable.
- Each locale update is retried independently; check `result.results[].status` for per-locale success/failure.
