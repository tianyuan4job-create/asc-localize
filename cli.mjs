#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { sync } from "./lib/sync.mjs";
import { syncGooglePlay } from "./lib/google-play.mjs";
import { createJwt } from "./lib/jwt.mjs";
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

function readEnv(name, required = true) {
  const value = process.env[name];
  if (required && !value) throw new Error(`Missing required env var: ${name}`);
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
  -p, --platform <name>  Platform: ios | android | both (default: ios)
  -f, --file <path>      Path to localizations.json (default: ./localizations.json)
  -d, --dry-run          Preview changes without applying
  --list-existing        List current ASC localizations and exit (iOS only)
  --json                 Output JSON (for AI integration)
  --skip-name            Skip updating name/subtitle
  --skip-description     Skip updating description
  --skip-whats-new       Skip updating whatsNew
  -h, --help             Show this help

iOS Environment variables (or .env file):
  ASC_ISSUER_ID          Team Key Issuer ID
  ASC_KEY_ID             App Store Connect API Key ID
  ASC_PRIVATE_KEY_PATH   Absolute path to .p8 private key
  ASC_BUNDLE_ID          App bundle id (e.g. com.example.app)
  ASC_VERSION_STRING     App version string (e.g. 1.5.0)

Android Environment variables (or .env file):
  GP_SERVICE_ACCOUNT_JSON_PATH  Path to Google Play service account JSON
  GP_PACKAGE_NAME               Android package name (e.g. com.example.app)

Examples:
  asc-localize --platform ios --list-existing --json
  asc-localize --platform ios --file localizations.json --dry-run
  asc-localize --platform android --file localizations.json --dry-run
  asc-localize --platform both --file localizations.json --skip-name
  asc-localize --platform android --file localizations.json --json
`);
}

async function runIos({ fileArg, dryRun, jsonOutput, skipName, skipDescription, skipWhatsNew }) {
  const issuerId = readEnv("ASC_ISSUER_ID");
  const keyId = readEnv("ASC_KEY_ID");
  const privateKeyPath = readEnv("ASC_PRIVATE_KEY_PATH");
  const bundleId = readEnv("ASC_BUNDLE_ID");
  const versionString = readEnv("ASC_VERSION_STRING");
  const privateKeyPem = fs.readFileSync(privateKeyPath, "utf8");
  const token = createJwt({ issuerId, keyId, privateKeyPem });

  const listExisting = exists("--list-existing");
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
      platform: "ios",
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

    console.log(JSON.stringify(result, null, 2));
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

  const output = {
    platform: "ios",
    app: result.app,
    version: result.version,
    dryRun: result.dryRun,
    results: result.results,
  };

  if (jsonOutput) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    console.log(`\nApp: ${result.app.name} (${result.app.bundleId})`);
    console.log(`Version: ${result.version}`);
    console.log(`Mode: ${result.dryRun ? "dry-run" : "applied"}`);
    const ok = result.results.filter((r) => r.status === "ok").length;
    const err = result.results.filter((r) => r.status === "error").length;
    console.log(`Results: ${ok} ok, ${err} error${err > 0 ? " (see above)" : ""}`);
  }
}

async function runAndroid({ fileArg, dryRun, jsonOutput }) {
  const serviceAccountPath = readEnv("GP_SERVICE_ACCOUNT_JSON_PATH");
  const packageName = readEnv("GP_PACKAGE_NAME");
  const serviceAccountJson = JSON.parse(fs.readFileSync(serviceAccountPath, "utf8"));

  const localizations = JSON.parse(
    fs.readFileSync(path.resolve(fileArg || "localizations.json"), "utf8"),
  );

  const onProgress = jsonOutput
    ? undefined
    : (entry) => {
        const icon = entry.status === "ok" ? "✓" : "✗";
        const patches = entry.patches
          .map((p) => p.action)
          .join(", ");
        console.log(`  ${icon} ${entry.locale}${patches ? ` (${patches})` : ""}${entry.error ? ` — ${entry.error.message}` : ""}`);
      };

  const result = await syncGooglePlay({
    serviceAccountJson,
    packageName,
    localizations,
    dryRun,
    onProgress,
  });

  const output = {
    platform: "android",
    packageName: result.packageName,
    editId: result.editId,
    dryRun: result.dryRun,
    results: result.results,
  };

  if (jsonOutput) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    console.log(`\nPackage: ${result.packageName}`);
    console.log(`Edit ID: ${result.editId}`);
    console.log(`Mode: ${result.dryRun ? "dry-run" : "applied"}`);
    const ok = result.results.filter((r) => r.status === "ok").length;
    const err = result.results.filter((r) => r.status === "error").length;
    console.log(`Results: ${ok} ok, ${err} error${err > 0 ? " (see above)" : ""}`);
  }
}

async function main() {
  if (exists("--help") || exists("-h")) {
    printHelp();
    return;
  }

  const platform = (getArgValue("--platform") || getArgValue("-p") || "ios").toLowerCase();
  if (!["ios", "android", "both"].includes(platform)) {
    console.error(`Unknown platform: ${platform}. Use ios, android, or both.`);
    process.exitCode = 1;
    return;
  }

  const dryRun = exists("--dry-run");
  const jsonOutput = exists("--json");
  const skipName = exists("--skip-name");
  const skipDescription = exists("--skip-description");
  const skipWhatsNew = exists("--skip-whats-new");
  const fileArg = getArgValue("--file") || getArgValue("-f");

  const allResults = [];

  if (platform === "ios" || platform === "both") {
    console.log("=== iOS (App Store Connect) ===");
    await runIos({ fileArg, dryRun, jsonOutput, skipName, skipDescription, skipWhatsNew });
    console.log("");
  }

  if (platform === "android" || platform === "both") {
    console.log("=== Android (Google Play) ===");
    await runAndroid({ fileArg, dryRun, jsonOutput });
    console.log("");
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
