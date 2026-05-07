#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";

// Load .env from cwd for backward compatibility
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

import { sync } from "./lib/sync.mjs";
import { syncGooglePlay, syncGooglePlayReleaseNotes } from "./lib/google-play.mjs";
import { createJwt } from "./lib/jwt.mjs";
import {
  getAppByBundleId,
  getIosAppInfo,
  getVersion,
  getLocalizationsMap,
} from "./lib/api.mjs";
import {
  resolveCredentials,
  saveConfig,
  hasConfig,
} from "./lib/config.mjs";
import { validateLocalizations, formatValidationErrors } from "./lib/validate.mjs";
import {
  setupWizard,
  selectUpdateType,
  selectMetadataFields,
  selectPlatforms,
  askFilePath,
  confirm,
} from "./lib/interactive.mjs";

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
  -f, --file <path>      Path to localizations JSON (default: ./localizations.json)
  -d, --dry-run          Preview changes without applying
  --interactive          Run interactive mode
  --setup                Run setup wizard to configure credentials
  --list-existing        List current ASC localizations and exit (iOS only)
  --json                 Output JSON (for AI integration)
  --skip-name            Skip updating name/title
  --skip-subtitle        Skip updating subtitle
  --skip-description     Skip updating description
  --skip-whats-new       Skip updating whatsNew
  --update-release-notes Update Google Play release notes from iOS whatsNew
  --track <name>         Track for release notes: internal | alpha | beta | production (default: internal)
  -h, --help             Show this help

Environment variables (or .env file):
  iOS (App Store Connect):
    ASC_ISSUER_ID          Team Key Issuer ID
    ASC_KEY_ID             App Store Connect API Key ID
    ASC_PRIVATE_KEY_PATH   Absolute path to .p8 private key
    ASC_BUNDLE_ID          App bundle id
    ASC_VERSION_STRING     App version string

  Android (Google Play):
    GP_SERVICE_ACCOUNT_JSON_PATH  Path to service account JSON
    GP_PACKAGE_NAME               Android package name

Examples:
  asc-localize --interactive
  asc-localize --setup
  asc-localize --platform ios --file store-metadata.json --dry-run
  asc-localize --platform android --file store-metadata.json --dry-run
  asc-localize --platform both --file store-metadata.json --skip-name
`);
}

function validate(data, platform) {
  const errors = validateLocalizations(data, platform);
  if (errors.length > 0) {
    console.error(formatValidationErrors(errors));
    process.exitCode = 1;
    throw new Error("Validation failed. Fix the issues above and try again.");
  }
}

async function runIos({
  fileArg,
  dryRun,
  jsonOutput,
  skipName,
  skipSubtitle,
  skipDescription,
  skipWhatsNew,
}) {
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

  validate(localizations, "ios");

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
    skipSubtitle,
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

async function runAndroid({
  fileArg,
  dryRun,
  jsonOutput,
  skipName,
  skipSubtitle,
  skipDescription,
}) {
  const serviceAccountPath = readEnv("GP_SERVICE_ACCOUNT_JSON_PATH");
  const packageName = readEnv("GP_PACKAGE_NAME");
  const serviceAccountJson = JSON.parse(fs.readFileSync(serviceAccountPath, "utf8"));

  const localizations = JSON.parse(
    fs.readFileSync(path.resolve(fileArg || "localizations.json"), "utf8"),
  );

  validate(localizations, "android");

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
    skipTitle: skipName,
    skipShortDescription: skipSubtitle,
    skipFullDescription: skipDescription,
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

async function fetchIosWhatsNew() {
  const issuerId = readEnv("ASC_ISSUER_ID");
  const keyId = readEnv("ASC_KEY_ID");
  const privateKeyPath = readEnv("ASC_PRIVATE_KEY_PATH");
  const bundleId = readEnv("ASC_BUNDLE_ID");
  const versionString = readEnv("ASC_VERSION_STRING");
  const privateKeyPem = fs.readFileSync(privateKeyPath, "utf8");
  const token = createJwt({ issuerId, keyId, privateKeyPem });

  const app = await getAppByBundleId(token, bundleId);
  const version = await getVersion(token, app.id, versionString);
  const versionMap = await getLocalizationsMap(
    token,
    `/appStoreVersions/${version.id}/appStoreVersionLocalizations`,
  );

  const localizations = {};
  for (const [locale, row] of versionMap) {
    const whatsNew = row.attributes?.whatsNew;
    if (whatsNew) {
      localizations[locale] = { whatsNew };
    }
  }

  return localizations;
}

async function runUpdateReleaseNotes({ track, dryRun, jsonOutput }) {
  const serviceAccountPath = readEnv("GP_SERVICE_ACCOUNT_JSON_PATH");
  const packageName = readEnv("GP_PACKAGE_NAME");
  const serviceAccountJson = JSON.parse(fs.readFileSync(serviceAccountPath, "utf8"));

  // Fetch Apple Store whatsNew translations
  console.log("Fetching iOS whatsNew translations...\n");
  const iosLocalizations = await fetchIosWhatsNew();
  const localeCount = Object.keys(iosLocalizations).length;
  console.log(`Found ${localeCount} iOS locales with whatsNew:\n`);
  for (const [locale, data] of Object.entries(iosLocalizations)) {
    const preview = data.whatsNew.slice(0, 60) + (data.whatsNew.length > 60 ? "..." : "");
    console.log(`  ${locale}: ${preview}`);
  }
  console.log("");

  const onProgress = jsonOutput
    ? undefined
    : (entry) => {
        const icon = entry.status === "ok" ? "✓" : "✗";
        const patches = entry.patches
          .map((p) => p.action)
          .join(", ");
        console.log(`  ${icon} ${entry.release}${patches ? ` (${patches})` : ""}${entry.error ? ` — ${entry.error.message}` : ""}`);
      };

  const result = await syncGooglePlayReleaseNotes({
    serviceAccountJson,
    packageName,
    localizations: iosLocalizations,
    track,
    dryRun,
    onProgress,
  });

  const output = {
    platform: "android",
    packageName: result.packageName,
    editId: result.editId,
    track: result.track,
    dryRun: result.dryRun,
    results: result.results,
  };

  if (jsonOutput) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    console.log(`\nPackage: ${result.packageName}`);
    console.log(`Track: ${result.track}`);
    console.log(`Edit ID: ${result.editId}`);
    console.log(`Mode: ${result.dryRun ? "dry-run" : "applied"}`);
    const ok = result.results.filter((r) => r.status === "ok").length;
    const err = result.results.filter((r) => r.status === "error").length;
    console.log(`Results: ${ok} ok, ${err} error${err > 0 ? " (see above)" : ""}`);
  }
}

async function runInteractiveMode() {
  let config = resolveCredentials();

  if (!config) {
    config = await setupWizard();
    saveConfig(config);
    console.log("\n✓ Config saved to ~/.config/asc-localize/config.json\n");
  }

  const updateType = await selectUpdateType();

  let metadataFields = [];
  let metadataPath = null;
  let whatsnewPath = null;

  if (updateType === "metadata" || updateType === "both") {
    metadataFields = await selectMetadataFields();
    metadataPath = await askFilePath("store-metadata.json");
  }

  if (updateType === "whatsnew" || updateType === "both") {
    whatsnewPath = await askFilePath("whats-new.json");
  }

  const platforms = await selectPlatforms(config);

  // Load and merge content files
  let mergedLocalizations = {};

  if (metadataPath) {
    const metadata = JSON.parse(fs.readFileSync(path.resolve(metadataPath), "utf8"));
    for (const [locale, data] of Object.entries(metadata)) {
      mergedLocalizations[locale] = { ...mergedLocalizations[locale], ...data };
    }
  }

  if (whatsnewPath) {
    const whatsnew = JSON.parse(fs.readFileSync(path.resolve(whatsnewPath), "utf8"));
    for (const [locale, data] of Object.entries(whatsnew)) {
      mergedLocalizations[locale] = { ...mergedLocalizations[locale], ...data };
    }
  }

  // Derive skip flags from selected fields
  const allFields = ["name", "subtitle", "shortDescription", "fullDescription", "whatsNew"];
  const selected = new Set(updateType === "whatsnew" ? ["whatsNew"] : metadataFields);
  if (updateType === "both") {
    selected.add("whatsNew");
  }

  const skipName = !selected.has("name");
  const skipSubtitle = !selected.has("subtitle");
  const skipDescription = !selected.has("fullDescription") && !selected.has("description");
  const skipWhatsNew = !selected.has("whatsNew");

  // Set env vars from config for the existing run functions
  if (config.ios) {
    process.env.ASC_ISSUER_ID = config.ios.issuerId;
    process.env.ASC_KEY_ID = config.ios.keyId;
    process.env.ASC_PRIVATE_KEY_PATH = config.ios.privateKeyPath;
    process.env.ASC_BUNDLE_ID = config.ios.bundleId;
    process.env.ASC_VERSION_STRING = config.ios.versionString;
  }
  if (config.android) {
    process.env.GP_SERVICE_ACCOUNT_JSON_PATH = config.android.serviceAccountJsonPath;
    process.env.GP_PACKAGE_NAME = config.android.packageName;
  }

  const jsonOutput = exists("--json");

  // Dry-run preview
  console.log("\n--- Preview (dry-run) ---\n");

  if (platforms.includes("ios") && config.ios) {
    console.log("=== iOS (App Store Connect) ===");
    await runIos({
      fileArg: metadataPath || whatsnewPath,
      dryRun: true,
      jsonOutput,
      skipName,
      skipSubtitle,
      skipDescription,
      skipWhatsNew,
    });
    console.log("");
  }

  if (platforms.includes("android") && config.android) {
    console.log("=== Android (Google Play) ===");
    await runAndroid({
      fileArg: metadataPath || whatsnewPath,
      dryRun: true,
      jsonOutput,
      skipName,
      skipSubtitle,
      skipDescription,
    });
    console.log("");
  }

  const shouldApply = await confirm("Apply these changes?");
  if (!shouldApply) {
    console.log("Cancelled. No changes were applied.");
    return;
  }

  // Apply
  console.log("\n--- Applying ---\n");

  if (platforms.includes("ios") && config.ios) {
    console.log("=== iOS (App Store Connect) ===");
    await runIos({
      fileArg: metadataPath || whatsnewPath,
      dryRun: false,
      jsonOutput,
      skipName,
      skipSubtitle,
      skipDescription,
      skipWhatsNew,
    });
    console.log("");
  }

  if (platforms.includes("android") && config.android) {
    console.log("=== Android (Google Play) ===");
    await runAndroid({
      fileArg: metadataPath || whatsnewPath,
      dryRun: false,
      jsonOutput,
      skipName,
      skipSubtitle,
      skipDescription,
    });
    console.log("");
  }
}

async function main() {
  if (exists("--help") || exists("-h")) {
    printHelp();
    return;
  }

  if (exists("--setup")) {
    const config = await setupWizard();
    saveConfig(config);
    console.log("\n✓ Config saved to ~/.config/asc-localize/config.json\n");
    return;
  }

  if (exists("--update-release-notes")) {
    const track = getArgValue("--track") || "internal";
    const dryRun = exists("--dry-run");
    const jsonOutput = exists("--json");
    console.log("=== Google Play Release Notes Update ===\n");
    await runUpdateReleaseNotes({ track, dryRun, jsonOutput });
    return;
  }

  if (exists("--interactive") || !hasConfig()) {
    await runInteractiveMode();
    return;
  }

  // Non-interactive mode (backward compatible)
  const platform = (getArgValue("--platform") || getArgValue("-p") || "ios").toLowerCase();
  if (!["ios", "android", "both"].includes(platform)) {
    console.error(`Unknown platform: ${platform}. Use ios, android, or both.`);
    process.exitCode = 1;
    return;
  }

  const dryRun = exists("--dry-run");
  const jsonOutput = exists("--json");
  const skipName = exists("--skip-name");
  const skipSubtitle = exists("--skip-subtitle");
  const skipDescription = exists("--skip-description");
  const skipWhatsNew = exists("--skip-whats-new");
  const fileArg = getArgValue("--file") || getArgValue("-f");

  if (platform === "ios" || platform === "both") {
    console.log("=== iOS (App Store Connect) ===");
    await runIos({ fileArg, dryRun, jsonOutput, skipName, skipSubtitle, skipDescription, skipWhatsNew });
    console.log("");
  }

  if (platform === "android" || platform === "both") {
    console.log("=== Android (Google Play) ===");
    await runAndroid({ fileArg, dryRun, jsonOutput, skipName, skipSubtitle, skipDescription });
    console.log("");
  }
}

main().catch((error) => {
  if (exists("--json")) {
    console.log(JSON.stringify({ error: error.message }));
  } else {
    console.error(error.message || error);
  }
  process.exitCode = 1;
});
