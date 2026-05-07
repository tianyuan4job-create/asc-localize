#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const API_BASE = "https://api.appstoreconnect.apple.com/v1";

function readEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

function base64url(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function derToJose(signature, outputLength = 64) {
  const bytes = Buffer.from(signature);
  if (bytes[0] !== 0x30) {
    throw new Error("Invalid DER signature format");
  }

  let offset = 2;
  if (bytes[1] & 0x80) {
    offset = 2 + (bytes[1] & 0x7f);
  }

  if (bytes[offset] !== 0x02) {
    throw new Error("Invalid DER signature integer marker for r");
  }

  const rLength = bytes[offset + 1];
  const r = bytes.subarray(offset + 2, offset + 2 + rLength);
  offset = offset + 2 + rLength;

  if (bytes[offset] !== 0x02) {
    throw new Error("Invalid DER signature integer marker for s");
  }

  const sLength = bytes[offset + 1];
  const s = bytes.subarray(offset + 2, offset + 2 + sLength);

  const rawLength = outputLength / 2;
  const rPadded = Buffer.concat([
    Buffer.alloc(Math.max(0, rawLength - r.length)),
    r.slice(-rawLength),
  ]);
  const sPadded = Buffer.concat([
    Buffer.alloc(Math.max(0, rawLength - s.length)),
    s.slice(-rawLength),
  ]);

  return Buffer.concat([rPadded, sPadded]);
}

function createJwt({ issuerId, keyId, privateKeyPem }) {
  const now = Math.floor(Date.now() / 1000);
  const header = {
    alg: "ES256",
    kid: keyId,
    typ: "JWT",
  };
  const payload = {
    iss: issuerId,
    aud: "appstoreconnect-v1",
    exp: now + 60 * 15,
  };

  const encodedHeader = base64url(JSON.stringify(header));
  const encodedPayload = base64url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signatureDer = crypto.sign(
    "sha256",
    Buffer.from(signingInput),
    crypto.createPrivateKey(privateKeyPem),
  );

  return `${signingInput}.${base64url(derToJose(signatureDer))}`;
}

async function apiRequest(token, requestPath, options = {}) {
  const url = requestPath.startsWith("http")
    ? requestPath
    : `${API_BASE}${requestPath}`;

  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });

  const text = await response.text();
  const body = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(
      `API ${response.status} ${response.statusText} for ${requestPath}\n${JSON.stringify(body, null, 2)}`,
    );
  }

  return body;
}

async function listAll(token, requestPath) {
  let next = requestPath;
  const rows = [];

  while (next) {
    const body = await apiRequest(token, next);
    rows.push(...(body.data || []));
    next = body.links?.next || null;
  }

  return rows;
}

function getArgValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1 || index === process.argv.length - 1) {
    return null;
  }
  return process.argv[index + 1];
}

async function getAppByBundleId(token, bundleId) {
  const body = await apiRequest(
    token,
    `/apps?filter[bundleId]=${encodeURIComponent(bundleId)}`,
  );
  const app = body.data?.[0];
  if (!app) {
    throw new Error(`App not found for bundle id: ${bundleId}`);
  }
  return app;
}

async function getIosAppInfo(token, appId) {
  const rows = await listAll(token, `/apps/${appId}/appInfos`);
  const item = rows[0];
  if (!item) {
    throw new Error(`No iOS appInfo found for app id: ${appId}`);
  }
  return item;
}

async function getVersion(token, appId, versionString) {
  const rows = await listAll(token, `/apps/${appId}/appStoreVersions`);

  const matched = rows.find(
    (row) => row.attributes?.versionString === versionString,
  );

  if (!matched) {
    const known = rows.map((row) => row.attributes?.versionString).join(", ");
    throw new Error(
      `Version ${versionString} not found. Available iOS versions: ${known}`,
    );
  }

  return matched;
}

async function getLocalizationsMap(token, requestPath) {
  const rows = await listAll(token, requestPath);
  return new Map(rows.map((row) => [row.attributes?.locale, row]));
}

async function upsertAppInfoLocalization(
  token,
  appInfoId,
  existing,
  locale,
  payload,
  dryRun,
) {
  const attributes = {};

  if (payload.name) attributes.name = payload.name;
  if (payload.subtitle) attributes.subtitle = payload.subtitle;
  if (payload.privacyPolicyUrl) {
    attributes.privacyPolicyUrl = payload.privacyPolicyUrl;
  }

  if (Object.keys(attributes).length === 0) {
    return;
  }

  if (existing) {
    if (dryRun) {
      console.log(`[dry-run] PATCH appInfoLocalization ${locale}`, attributes);
      return;
    }

    await apiRequest(token, `/appInfoLocalizations/${existing.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        data: {
          id: existing.id,
          type: "appInfoLocalizations",
          attributes,
        },
      }),
    });
    return;
  }

  if (dryRun) {
    console.log(`[dry-run] POST appInfoLocalization ${locale}`, attributes);
    return;
  }

  await apiRequest(token, "/appInfoLocalizations", {
    method: "POST",
    body: JSON.stringify({
      data: {
        type: "appInfoLocalizations",
        attributes: {
          locale,
          ...attributes,
        },
        relationships: {
          appInfo: {
            data: {
              type: "appInfos",
              id: appInfoId,
            },
          },
        },
      },
    }),
  });
}

async function upsertVersionLocalization(
  token,
  versionId,
  existing,
  locale,
  payload,
  dryRun,
) {
  const attributes = {};

  if (payload.description) attributes.description = payload.description;
  if (payload.keywords) attributes.keywords = payload.keywords;
  if (payload.promotionalText) {
    attributes.promotionalText = payload.promotionalText;
  }
  if (payload.marketingUrl) attributes.marketingUrl = payload.marketingUrl;
  if (payload.supportUrl) attributes.supportUrl = payload.supportUrl;
  if (payload.whatsNew) attributes.whatsNew = payload.whatsNew;

  if (Object.keys(attributes).length === 0) {
    return;
  }

  if (existing) {
    if (dryRun) {
      console.log(
        `[dry-run] PATCH appStoreVersionLocalization ${locale}`,
        attributes,
      );
      return;
    }

    await apiRequest(token, `/appStoreVersionLocalizations/${existing.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        data: {
          id: existing.id,
          type: "appStoreVersionLocalizations",
          attributes,
        },
      }),
    });
    return;
  }

  if (dryRun) {
    console.log(
      `[dry-run] POST appStoreVersionLocalization ${locale}`,
      attributes,
    );
    return;
  }

  await apiRequest(token, "/appStoreVersionLocalizations", {
    method: "POST",
    body: JSON.stringify({
      data: {
        type: "appStoreVersionLocalizations",
        attributes: {
          locale,
          ...attributes,
        },
        relationships: {
          appStoreVersion: {
            data: {
              type: "appStoreVersions",
              id: versionId,
            },
          },
        },
      },
    }),
  });
}

async function main() {
  const bundleId = readEnv("ASC_BUNDLE_ID");
  const issuerId = readEnv("ASC_ISSUER_ID");
  const keyId = readEnv("ASC_KEY_ID");
  const privateKeyPath = readEnv("ASC_PRIVATE_KEY_PATH");
  const versionString = readEnv("ASC_VERSION_STRING");
  const listExisting = process.argv.includes("--list-existing");

  const dryRun = process.argv.includes("--dry-run");
  const fileArg =
    getArgValue("--file") ||
    path.resolve(process.cwd(), "localizations.sample.json");

  const privateKeyPem = fs.readFileSync(privateKeyPath, "utf8");
  const token = createJwt({ issuerId, keyId, privateKeyPem });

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

  if (listExisting) {
    const appInfoLocales = [...appInfoMap.values()].map((row) => ({
      locale: row.attributes?.locale,
      name: row.attributes?.name || "",
      subtitle: row.attributes?.subtitle || "",
    }));
    const versionLocales = [...versionMap.values()].map((row) => ({
      locale: row.attributes?.locale,
      description: row.attributes?.description ? "yes" : "",
      keywords: row.attributes?.keywords ? "yes" : "",
      promotionalText: row.attributes?.promotionalText ? "yes" : "",
      whatsNew: row.attributes?.whatsNew || "",
    }));

    console.log(
      JSON.stringify(
        {
          app: app.attributes?.name,
          bundleId,
          version: version.attributes?.versionString,
          appInfoLocalizations: appInfoLocales,
          appStoreVersionLocalizations: versionLocales,
        },
        null,
        2,
      ),
    );
    return;
  }

  const localizations = JSON.parse(fs.readFileSync(fileArg, "utf8"));

  console.log(`App: ${app.attributes?.name} (${bundleId})`);
  console.log(`Version: ${version.attributes?.versionString}`);
  console.log(`Mode: ${dryRun ? "dry-run" : "apply"}`);

  for (const [locale, payload] of Object.entries(localizations)) {
    console.log(`Processing locale: ${locale}`);

    await upsertAppInfoLocalization(
      token,
      appInfo.id,
      appInfoMap.get(locale),
      locale,
      payload,
      dryRun,
    );

    await upsertVersionLocalization(
      token,
      version.id,
      versionMap.get(locale),
      locale,
      payload,
      dryRun,
    );
  }

  console.log("Finished.");
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
