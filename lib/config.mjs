import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export function getConfigDir() {
  const home = os.homedir();
  return path.join(home, ".config", "asc-localize");
}

export function getConfigPath() {
  return path.join(getConfigDir(), "config.json");
}

export function loadConfig() {
  const configPath = getConfigPath();
  if (!fs.existsSync(configPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch {
    return null;
  }
}

export function saveConfig(config) {
  const dir = getConfigDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(getConfigPath(), JSON.stringify(config, null, 2), "utf8");
}

export function hasConfig() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(envPath)) return true;
  const configPath = getConfigPath();
  if (fs.existsSync(configPath)) return true;
  return false;
}

export function loadEnvFile() {
  const envPath = path.resolve(process.cwd(), ".env");
  const env = {};
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, "utf8");
    for (const line of content.split("\n")) {
      const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (match) {
        const [, key, value] = match;
        env[key] = value.trim().replace(/^["']|["']$/g, "");
      }
    }
  }
  return env;
}

export function buildConfigFromEnv(env) {
  const config = {};
  if (env.ASC_ISSUER_ID || env.ASC_KEY_ID || env.ASC_PRIVATE_KEY_PATH) {
    config.ios = {
      issuerId: env.ASC_ISSUER_ID || "",
      keyId: env.ASC_KEY_ID || "",
      privateKeyPath: env.ASC_PRIVATE_KEY_PATH || "",
      bundleId: env.ASC_BUNDLE_ID || "",
      versionString: env.ASC_VERSION_STRING || "",
    };
  }
  if (env.GP_SERVICE_ACCOUNT_JSON_PATH || env.GP_PACKAGE_NAME) {
    config.android = {
      serviceAccountJsonPath: env.GP_SERVICE_ACCOUNT_JSON_PATH || "",
      packageName: env.GP_PACKAGE_NAME || "",
    };
  }
  return config;
}

export function resolveCredentials() {
  const env = loadEnvFile();
  if (Object.keys(env).length > 0) {
    return buildConfigFromEnv(env);
  }
  return loadConfig();
}
