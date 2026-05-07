export const VALIDATION_RULES = {
  name: { limit: 30, platforms: ["ios"], label: "name" },
  subtitle: { limit: 30, platforms: ["ios"], label: "subtitle" },
  title: { limit: 30, platforms: ["android"], label: "title" },
  shortDescription: { limit: 80, platforms: ["android"], label: "short description" },
  description: { limit: 4000, platforms: ["ios"], label: "description" },
  fullDescription: { limit: 4000, platforms: ["android"], label: "full description" },
  whatsNew: { limit: 4000, platforms: ["ios"], label: "what's new" },
};

export function validateLocalizations(localizations, platform) {
  const errors = [];
  for (const [locale, payload] of Object.entries(localizations)) {
    for (const [field, rule] of Object.entries(VALIDATION_RULES)) {
      if (!rule.platforms.includes(platform)) continue;
      const value = payload[field];
      if (typeof value !== "string") continue;
      if (value.length > rule.limit) {
        errors.push({
          locale,
          field,
          label: rule.label,
          limit: rule.limit,
          actual: value.length,
          value: value.slice(0, 50) + (value.length > 50 ? "..." : ""),
        });
      }
    }
  }
  return errors;
}

export function formatValidationErrors(errors) {
  if (errors.length === 0) return "";
  const lines = errors.map(
    (e) =>
      `  ${e.locale} → ${e.label}: ${e.actual}/${e.limit} chars "${e.value}"`
  );
  return `Validation failed (${errors.length} error${errors.length > 1 ? "s" : ""}):\n${lines.join("\n")}`;
}
