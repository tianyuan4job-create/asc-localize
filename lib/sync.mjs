import { createJwt } from "./jwt.mjs";
import {
  getAppByBundleId,
  getIosAppInfo,
  getVersion,
  getLocalizationsMap,
  patchAppInfoLocalization,
  postAppInfoLocalization,
  patchVersionLocalization,
  postVersionLocalization,
} from "./api.mjs";

export async function sync({
  issuerId,
  keyId,
  privateKeyPem,
  bundleId,
  versionString,
  localizations,
  dryRun = false,
  skipName = false,
  skipDescription = false,
  skipWhatsNew = false,
  onProgress,
}) {
  const results = [];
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

  for (const [locale, payload] of Object.entries(localizations)) {
    const entry = { locale, status: "ok", patches: [] };

    try {
      // App Info: name, subtitle
      if (!skipName) {
        const infoAttrs = {};
        if (payload.name) infoAttrs.name = payload.name;
        if (payload.subtitle) infoAttrs.subtitle = payload.subtitle;

        if (Object.keys(infoAttrs).length > 0) {
          const existing = appInfoMap.get(locale);
          if (dryRun) {
            entry.patches.push({ type: "appInfo", action: existing ? "PATCH" : "POST", locale, attributes: infoAttrs });
          } else if (existing) {
            await patchAppInfoLocalization(token, existing.id, infoAttrs);
            entry.patches.push({ type: "appInfo", action: "PATCH", locale, id: existing.id });
          } else {
            await postAppInfoLocalization(token, appInfo.id, locale, infoAttrs);
            entry.patches.push({ type: "appInfo", action: "POST", locale });
          }
        }
      }

      // Version: description, keywords, promotionalText, marketingUrl, supportUrl, whatsNew
      const versionAttrs = {};
      if (!skipDescription && payload.description) versionAttrs.description = payload.description;
      if (payload.keywords) versionAttrs.keywords = payload.keywords;
      if (payload.promotionalText) versionAttrs.promotionalText = payload.promotionalText;
      if (payload.marketingUrl) versionAttrs.marketingUrl = payload.marketingUrl;
      if (payload.supportUrl) versionAttrs.supportUrl = payload.supportUrl;
      if (!skipWhatsNew && payload.whatsNew) versionAttrs.whatsNew = payload.whatsNew;

      if (Object.keys(versionAttrs).length > 0) {
        const existing = versionMap.get(locale);
        if (dryRun) {
          entry.patches.push({ type: "version", action: existing ? "PATCH" : "POST", locale, attributes: versionAttrs });
        } else if (existing) {
          await patchVersionLocalization(token, existing.id, versionAttrs);
          entry.patches.push({ type: "version", action: "PATCH", locale, id: existing.id });
        } else {
          await postVersionLocalization(token, version.id, locale, versionAttrs);
          entry.patches.push({ type: "version", action: "POST", locale });
        }
      }
    } catch (err) {
      entry.status = "error";
      entry.error = { message: err.message, status: err.status };
    }

    results.push(entry);
    if (onProgress) onProgress(entry);
  }

  return {
    app: { name: app.attributes?.name, bundleId },
    version: version.attributes?.versionString,
    dryRun,
    results,
  };
}
