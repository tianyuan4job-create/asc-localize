#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sync } from "./lib/sync.mjs";
import {
  createJwt,
} from "./lib/jwt.mjs";
import {
  getAppByBundleId,
  getIosAppInfo,
  getVersion,
  getLocalizationsMap,
} from "./lib/api.mjs";

// Try to load .env from cwd
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split("\n")) {
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (match) {
      const [, key, value] = match;
      if (!process.env[key]) process.env[key] = value.trim().replace(/^["']|["']$/g, "");
    }
  }
}

function readEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

function getArgValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1 || index === process.argv.length - 1) return null;
  return process.argv[index + 1];
}

function exists(flag) {
  return process.argv.includes(flag);
}

function printHelp() {
  console.log(`Usage: asc-localize [options]

Options:
  -f, --file <path>      Path to localizations.json (default: ./localizations.json)
  -d, --dry-run          Preview changes without applying
  --list-existing        List current ASC localizations and exit
  --json                 Output JSON (for AI integration)
  --skip-name            Skip updating name/subtitle
  --skip-description     Skip updating description
  --skip-whats-new       Skip updating whatsNew
  -h, --help             Show this help

Environment variables (or .env file):
  ASC_ISSUER_ID          Team Key Issuer ID
  ASC_KEY_ID             App Store Connect API Key ID
  ASC_PRIVATE_KEY_PATH   Absolute path to .p8 private key
  ASC_BUNDLE_ID          App bundle id (e.g. com.example.app)
  ASC_VERSION_STRING     App version string (e.g. 1.5.0)

Examples:
  asc-localize --list-existing --json
  asc-localize --file localizations.json --dry-run
  asc-localize --file localizations.json --skip-name
  asc-localize --file localizations.json --json
`);
}

async function main() {
  if (exists("--help") || exists("-h")) {
    printHelp();
    return;
  }

  const listExisting = exists("--list-existing");
  const dryRun = exists("--dry-run");
  const jsonOutput = exists("--json");
  const skipName = exists("--skip-name");
  const skipDescription = exists("--skip-description");
  const skipWhatsNew = exists("--skip-whats-new");

  const fileArg = getArgValue("--file") || getArgValue("-f");
  const issuerId = readEnv("ASC_ISSUER_ID");
  const keyId = readEnv("ASC_KEY_ID");
  const privateKeyPath = readEnv("ASC_PRIVATE_KEY_PATH");
  const bundleId = readEnv("ASC_BUNDLE_ID");
  const versionString = readEnv("ASC_VERSION_STRING");
  const privateKeyPem = fs.readFileSync(privateKeyPath, "utf8");

  const token = createJwt({ issuerId, keyId, privateKeyPem });

  if (listExisting) {
    const app = await getAppByBundleId(token, bundleId);
    const appInfo = await getIosAppInfo(token, app.id);
    const version = await getVersion(token, app.id, versionString);

    const appInfoMap = await getLocalizationsMap(
      token,
      `/appInfos/${appInfo.id}/appInfoLocalizations`,
    );
    const versionMap = await getLocalizationsMap(
      token,
      `/appStoreVersions/${version.id}/appStoreVersionLocalizations`,
    );

    const result = {
      app: app.attributes?.name,
      bundleId,
      version: version.attributes?.versionString,
      appInfoLocalizations: [...appInfoMap.values()].map((row) => ({
        locale: row.attributes?.locale,
        name: row.attributes?.name || "",
        subtitle: row.attributes?.subtitle || "",
      })),
      appStoreVersionLocalizations: [...versionMap.values()].map((row) => ({
        locale: row.attributes?.locale,
        description: row.attributes?.description ? "yes" : "",
        keywords: row.attributes?.keywords ? "yes" : "",
        promotionalText: row.attributes?.promotionalText || "",
        whatsNew: row.attributes?.whatsNew || "",
      })),
    };

    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
    return;
  }

  const localizations = JSON.parse(
    fs.readFileSync(path.resolve(fileArg || "localizations.json"), "utf8"),
  );

  const onProgress = jsonOutput
    ? undefined
    : (entry) => {
        const icon = entry.status === "ok" ? "✓" : "✗";
        const patches = entry.patches
          .map((p) => `${p.type} ${p.action}`)
          .join(", ");
        console.log(`  ${icon} ${entry.locale}${patches ? ` (${patches})` : ""}${entry.error ? ` — ${entry.error.message}` : ""}`);
      };

  const result = await sync({
    issuerId,
    keyId,
    privateKeyPem,
    bundleId,
    versionString,
    localizations,
    dryRun,
    skipName,
    skipDescription,
    skipWhatsNew,
    onProgress,
  });

  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`\nApp: ${result.app.name} (${result.app.bundleId})`);
    console.log(`Version: ${result.version}`);
    console.log(`Mode: ${result.dryRun ? "dry-run" : "applied"}`);
    const ok = result.results.filter((r) => r.status === "ok").length;
    const err = result.results.filter((r) => r.status === "error").length;
    console.log(`Results: ${ok} ok, ${err} error${err > 0 ? " (see above)" : ""}`);
  }

  if (result.results.some((r) => r.status === "error")) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ error: error.message }));
  } else {
    console.error(error.message || error);
  }
  process.exitCode = 1;
});
