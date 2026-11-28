const ACCESS_ID = "admin";
const ACCESS_PASSWORD = "1122";

export const FEATURE_ACCESS_KEY = "beware.feature-access.v1";
export const RESTRICTED_FEATURE_SLUGS = ["coordination", "post-boost", "narrative-evolution"] as const;

export function isRestrictedFeatureSlug(slug: string): boolean {
  return (RESTRICTED_FEATURE_SLUGS as readonly string[]).includes(slug);
}

export function isValidFeatureAccessCredentials(id: string, password: string): boolean {
  return id.trim().toLowerCase() === ACCESS_ID && password === ACCESS_PASSWORD;
}
