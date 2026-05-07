import readline from "node:readline";
import { stdin, stdout } from "node:process";

function createInterface() {
  return readline.createInterface({ input: stdin, output: stdout });
}

export function prompt(question, defaultValue) {
  const rl = createInterface();
  const q = defaultValue ? `${question} (${defaultValue}): ` : `${question}: `;
  return new Promise((resolve) => {
    rl.question(q, (answer) => {
      rl.close();
      resolve(answer.trim() || defaultValue || "");
    });
  });
}

export async function confirm(question) {
  const answer = await prompt(`${question} (y/n)`, "n");
  return answer.toLowerCase() === "y" || answer.toLowerCase() === "yes";
}

export async function selectOne(question, options) {
  console.log(`\n${question}`);
  options.forEach((opt, i) => {
    console.log(`  ${i + 1}. ${opt.label}`);
  });
  const answer = await prompt("Select");
  const index = parseInt(answer, 10) - 1;
  if (index >= 0 && index < options.length) {
    return options[index].value;
  }
  return options[0].value;
}

export async function selectMultiple(question, options) {
  console.log(`\n${question}`);
  options.forEach((opt, i) => {
    console.log(`  ${i + 1}. ${opt.label}`);
  });
  console.log("  0. All of the above");
  const answer = await prompt("Select numbers separated by commas (e.g. 1,3)");
  const nums = answer.split(",").map((s) => parseInt(s.trim(), 10));
  if (nums.includes(0)) {
    return options.map((o) => o.value);
  }
  return nums
    .filter((n) => n > 0 && n <= options.length)
    .map((n) => options[n - 1].value);
}

export async function setupWizard() {
  console.log("\n=== asc-localize Setup ===\n");
  const config = {};

  const hasIos = await confirm("Do you want to configure iOS (App Store Connect)?");
  if (hasIos) {
    console.log("\n--- iOS Configuration ---");
    config.ios = {
      issuerId: await prompt("Issuer ID"),
      keyId: await prompt("Key ID"),
      privateKeyPath: await prompt("Private key path (.p8)"),
      bundleId: await prompt("Bundle ID"),
      versionString: await prompt("Version string (e.g. 1.5.0)"),
    };
  }

  const hasAndroid = await confirm("Do you want to configure Android (Google Play)?");
  if (hasAndroid) {
    console.log("\n--- Android Configuration ---");
    config.android = {
      serviceAccountJsonPath: await prompt("Service account JSON path"),
      packageName: await prompt("Package name"),
    };
  }

  if (!hasIos && !hasAndroid) {
    console.log("No platforms configured. Exiting.");
    process.exit(0);
  }

  return config;
}

export async function selectUpdateType() {
  return selectOne("What do you want to update?", [
    { label: "Store metadata (name, subtitle, short description, full description)", value: "metadata" },
    { label: "What's new (release notes)", value: "whatsnew" },
    { label: "Both", value: "both" },
  ]);
}

export async function selectMetadataFields() {
  const fields = await selectMultiple("Which metadata fields do you want to update?", [
    { label: "Name / Title", value: "name" },
    { label: "Subtitle", value: "subtitle" },
    { label: "Short description", value: "shortDescription" },
    { label: "Full description", value: "fullDescription" },
  ]);
  if (fields.length === 0) {
    console.log("No fields selected. Exiting.");
    process.exit(0);
  }
  return fields;
}

export async function selectPlatforms(config) {
  const available = [];
  if (config.ios) available.push({ label: "iOS", value: "ios" });
  if (config.android) available.push({ label: "Android", value: "android" });
  if (available.length === 0) {
    console.log("No platforms configured.");
    process.exit(1);
  }
  if (available.length === 1) {
    return [available[0].value];
  }
  return selectMultiple("Which platforms do you want to update?", available);
}

export async function askFilePath(defaultPath) {
  return prompt("Path to JSON file", defaultPath);
}
