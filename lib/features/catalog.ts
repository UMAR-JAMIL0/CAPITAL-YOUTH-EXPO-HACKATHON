export const FEATURE_CATALOG = [
  { slug: "claim-verification", label: "Claims", title: "Claim verification", phase: "PHASE 7", mode: "post" },
  { slug: "narrative-evolution", label: "Narrative", title: "Narrative evolution", phase: "PHASE 6", mode: "post" },
  { slug: "account-behavior", label: "Accounts", title: "Account behavior", phase: "PHASE 4", mode: "account" },
  { slug: "coordination", label: "Coordination", title: "Coordinated amplification", phase: "PHASE 5", mode: "post" },
  { slug: "post-boost", label: "Post boost", title: "Post boost assessment", phase: "PHASE 5", mode: "post" },
  { slug: "deepfake", label: "Deepfake", title: "Deepfake assessment", phase: "PHASE 8", mode: "media" },
  { slug: "image-reuse", label: "Image reuse", title: "Image reuse search", phase: "PHASE 8", mode: "media" },
] as const;

export type FeatureSlug = (typeof FEATURE_CATALOG)[number]["slug"];
export type FeatureDefinition = (typeof FEATURE_CATALOG)[number];

export function findFeature(slug: string): FeatureDefinition | undefined {
  return FEATURE_CATALOG.find((feature) => feature.slug === slug);
}
