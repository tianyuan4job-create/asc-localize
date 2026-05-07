const API_BASE = "https://api.appstoreconnect.apple.com/v1";

export async function apiRequest(token, requestPath, options = {}) {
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
    const err = new Error(
      `API ${response.status} ${response.statusText} for ${requestPath}\n${JSON.stringify(body, null, 2)}`,
    );
    err.status = response.status;
    err.body = body;
    throw err;
  }

  return body;
}

export async function listAll(token, requestPath) {
  let next = requestPath;
  const rows = [];

  while (next) {
    const body = await apiRequest(token, next);
    rows.push(...(body.data || []));
    next = body.links?.next || null;
  }

  return rows;
}

export async function getAppByBundleId(token, bundleId) {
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

export async function getIosAppInfo(token, appId) {
  const rows = await listAll(token, `/apps/${appId}/appInfos`);
  const item = rows[0];
  if (!item) {
    throw new Error(`No iOS appInfo found for app id: ${appId}`);
  }
  return item;
}

export async function getVersion(token, appId, versionString) {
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

export async function getLocalizationsMap(token, requestPath) {
  const rows = await listAll(token, requestPath);
  return new Map(rows.map((row) => [row.attributes?.locale, row]));
}

export async function patchAppInfoLocalization(token, existingId, attributes) {
  return apiRequest(token, `/appInfoLocalizations/${existingId}`, {
    method: "PATCH",
    body: JSON.stringify({
      data: { id: existingId, type: "appInfoLocalizations", attributes },
    }),
  });
}

export async function postAppInfoLocalization(token, appInfoId, locale, attributes) {
  return apiRequest(token, "/appInfoLocalizations", {
    method: "POST",
    body: JSON.stringify({
      data: {
        type: "appInfoLocalizations",
        attributes: { locale, ...attributes },
        relationships: {
          appInfo: { data: { type: "appInfos", id: appInfoId } },
        },
      },
    }),
  });
}

export async function patchVersionLocalization(token, existingId, attributes) {
  return apiRequest(token, `/appStoreVersionLocalizations/${existingId}`, {
    method: "PATCH",
    body: JSON.stringify({
      data: { id: existingId, type: "appStoreVersionLocalizations", attributes },
    }),
  });
}

export async function postVersionLocalization(token, versionId, locale, attributes) {
  return apiRequest(token, "/appStoreVersionLocalizations", {
    method: "POST",
    body: JSON.stringify({
      data: {
        type: "appStoreVersionLocalizations",
        attributes: { locale, ...attributes },
        relationships: {
          appStoreVersion: { data: { type: "appStoreVersions", id: versionId } },
        },
      },
    }),
  });
}
