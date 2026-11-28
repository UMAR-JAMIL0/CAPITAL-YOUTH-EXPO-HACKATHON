import { notFound, redirect } from "next/navigation";

const routes: Record<string, string> = {
  "claim-verification": "/claims",
  "account-behavior": "/accounts",
  coordination: "/network",
  "post-boost": "/trend-boost",
  "narrative-evolution": "/narrative",
  deepfake: "/visual-forensics?tool=deepfake",
  "image-reuse": "/visual-forensics?tool=image-reuse",
};

export default async function FeaturePage({ params }: { params: Promise<{ feature: string }> }) {
  const { feature: slug } = await params;
  const route = routes[slug];
  if (!route) notFound();
  redirect(route);
}
