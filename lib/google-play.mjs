import crypto from "node:crypto";

function base64url(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export async function getAccessToken(serviceAccountJson) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: serviceAccountJson.client_email,
    scope: "https://www.googleapis.com/auth/androidpublisher",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  };

  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signature = crypto.sign(
    "sha256",
    Buffer.from(signingInput),
    crypto.createPrivateKey(serviceAccountJson.private_key),
  );

  const jwt = `${signingInput}.${base64url(signature)}`;

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(jwt)}`,
  });

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(
      `Google OAuth error: ${response.status}\n${JSON.stringify(data, null, 2)}`,
    );
  }

  return data.access_token;
}

async function gpRequest(token, path, options = {}) {
  const url = path.startsWith("http")
    ? path
    : `https://androidpublisher.googleapis.com/androidpublisher/v3${path}`;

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
      `Google Play API ${response.status} for ${path}\n${JSON.stringify(body, null, 2)}`,
    );
    err.status = response.status;
    err.body = body;
    throw err;
  }

  return body;
}

export async function createEdit(token, packageName) {
  return gpRequest(token, `/applications/${encodeURIComponent(packageName)}/edits`, {
    method: "POST",
  });
}

export async function updateListing(
  token,
  packageName,
  editId,
  language,
  { title, fullDescription, shortDescription, video },
) {
  const body = { language };
  if (title !== undefined) body.title = title;
  if (fullDescription !== undefined) body.fullDescription = fullDescription;
  if (shortDescription !== undefined) body.shortDescription = shortDescription;
  if (video !== undefined) body.video = video;

  return gpRequest(
    token,
    `/applications/${encodeURIComponent(packageName)}/edits/${editId}/listings/${encodeURIComponent(language)}`,
    {
      method: "PUT",
      body: JSON.stringify(body),
    },
  );
}

export async function commitEdit(token, packageName, editId) {
  return gpRequest(
    token,
    `/applications/${encodeURIComponent(packageName)}/edits/${editId}:commit`,
    {
      method: "POST",
    },
  );
}

export async function listListings(token, packageName, editId) {
  return gpRequest(
    token,
    `/applications/${encodeURIComponent(packageName)}/edits/${editId}/listings`,
  );
}

export async function deleteEdit(token, packageName, editId) {
  return gpRequest(
    token,
    `/applications/${encodeURIComponent(packageName)}/edits/${editId}`,
    {
      method: "DELETE",
    },
  );
}

export async function listTracks(token, packageName, editId) {
  return gpRequest(
    token,
    `/applications/${encodeURIComponent(packageName)}/edits/${editId}/tracks`,
  );
}

export async function getTrack(token, packageName, editId, track) {
  return gpRequest(
    token,
    `/applications/${encodeURIComponent(packageName)}/edits/${editId}/tracks/${encodeURIComponent(track)}`,
  );
}

export async function updateTrack(token, packageName, editId, track, body) {
  return gpRequest(
    token,
    `/applications/${encodeURIComponent(packageName)}/edits/${editId}/tracks/${encodeURIComponent(track)}`,
    {
      method: "PUT",
      body: JSON.stringify(body),
    },
  );
}

export async function syncGooglePlay({
  serviceAccountJson,
  packageName,
  localizations,
  dryRun = false,
  skipTitle = false,
  skipShortDescription = false,
  skipFullDescription = false,
  onProgress,
}) {
  const token = await getAccessToken(serviceAccountJson);
  let edit;

  try {
    edit = await createEdit(token, packageName);
  } catch (err) {
    throw new Error(`Failed to create edit: ${err.message}`);
  }

  const results = [];

  for (const [locale, payload] of Object.entries(localizations)) {
    const entry = { locale, status: "ok", patches: [] };

    try {
      const gpPayload = {};
      if (!skipTitle && payload.title !== undefined) gpPayload.title = payload.title;
      if (!skipFullDescription && payload.fullDescription !== undefined) gpPayload.fullDescription = payload.fullDescription;
      if (!skipShortDescription && payload.shortDescription !== undefined) gpPayload.shortDescription = payload.shortDescription;
      if (payload.video !== undefined) gpPayload.video = payload.video;

      // Field mapping from ASC-style to Google Play
      if (!skipTitle && payload.name !== undefined) gpPayload.title = payload.name;
      if (!skipFullDescription && payload.description !== undefined) gpPayload.fullDescription = payload.description;
      if (!skipShortDescription && payload.subtitle !== undefined) gpPayload.shortDescription = payload.subtitle;

      if (Object.keys(gpPayload).length === 0) {
        entry.patches.push({ action: "skip", reason: "no relevant fields" });
        results.push(entry);
        if (onProgress) onProgress(entry);
        continue;
      }

      if (dryRun) {
        entry.patches.push({ action: "PUT", locale, attributes: gpPayload });
      } else {
        await updateListing(token, packageName, edit.id, locale, gpPayload);
        entry.patches.push({ action: "PUT", locale });
      }
    } catch (err) {
      entry.status = "error";
      entry.error = { message: err.message, status: err.status };
    }

    results.push(entry);
    if (onProgress) onProgress(entry);
  }

  if (!dryRun) {
    try {
      await commitEdit(token, packageName, edit.id);
    } catch (err) {
      throw new Error(`Failed to commit edit: ${err.message}`);
    }
  }

  return {
    packageName,
    editId: edit.id,
    dryRun,
    results,
  };
}

const ASC_TO_GP_LOCALE = {
  "ar-SA": "ar",
  "de-DE": "de-DE",
  "en-GB": "en-GB",
  "en-US": "en-US",
  "es-ES": "es-ES",
  "es-MX": "es-ES",
  "fr-CA": "fr-CA",
  "fr-FR": "fr-FR",
  "it": "it-IT",
  "ja": "ja-JP",
  "ko": "ko-KR",
  "pt-BR": "pt-BR",
  "pt-PT": "pt-PT",
  "tr": "tr-TR",
  "zh-Hans": "zh-CN",
  "zh-Hant": "zh-TW",
};

function mapAscLocalesToGp(ascLocalizations) {
  const gpLocalizations = {};
  for (const [ascLocale, data] of Object.entries(ascLocalizations)) {
    const gpLocale = ASC_TO_GP_LOCALE[ascLocale];
    if (gpLocale && data.whatsNew) {
      gpLocalizations[gpLocale] = data.whatsNew;
    }
  }
  return gpLocalizations;
}

export async function syncGooglePlayReleaseNotes({
  serviceAccountJson,
  packageName,
  localizations,
  track = "internal",
  dryRun = false,
  onProgress,
}) {
  const token = await getAccessToken(serviceAccountJson);
  const edit = await createEdit(token, packageName);

  try {
    const trackData = await getTrack(token, packageName, edit.id, track);
    const releases = trackData.releases || [];

    if (releases.length === 0) {
      throw new Error(`No releases found on track "${track}"`);
    }

    // Map Apple Store locales to Google Play
    const gpNotes = mapAscLocalesToGp(localizations);

    const results = [];

    for (const release of releases) {
      const releaseName = release.name || `versionCodes: ${release.versionCodes?.join(", ")}`;
      const entry = {
        release: releaseName,
        status: "ok",
        patches: [],
      };

      try {
        const releaseNotes = Object.entries(gpNotes).map(([language, text]) => ({
          language,
          text,
        }));

        if (releaseNotes.length === 0) {
          entry.patches.push({ action: "skip", reason: "no release notes to update" });
          results.push(entry);
          if (onProgress) onProgress(entry);
          continue;
        }

        const updatedRelease = {
          ...release,
          releaseNotes,
        };

        const updatedTrack = {
          ...trackData,
          releases: [updatedRelease],
        };

        if (dryRun) {
          entry.patches.push({ action: "PUT", track, release: releaseName, releaseNotes });
        } else {
          await updateTrack(token, packageName, edit.id, track, updatedTrack);
          entry.patches.push({ action: "PUT", track, release: releaseName });
        }
      } catch (err) {
        entry.status = "error";
        entry.error = { message: err.message, status: err.status };
      }

      results.push(entry);
      if (onProgress) onProgress(entry);
    }

    if (!dryRun) {
      await commitEdit(token, packageName, edit.id);
    }

    return {
      packageName,
      editId: edit.id,
      track,
      dryRun,
      results,
    };
  } catch (err) {
    // Clean up the edit if something went wrong
    try {
      await deleteEdit(token, packageName, edit.id);
    } catch {}
    throw err;
  }
}
