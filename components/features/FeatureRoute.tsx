import Link from "next/link";
import { notFound } from "next/navigation";
import FeatureWorkspace from "./FeatureWorkspace.tsx";
import ConsoleShell from "../console/ConsoleShell.tsx";
import FeatureAccessGate from "../auth/FeatureAccessGate.tsx";
import { findFeature } from "../../lib/features/catalog.ts";
import { isRestrictedFeatureSlug } from "../../lib/client/feature-access.ts";

export default function FeatureRoute({ slug }: { slug: string }) {
  const feature = findFeature(slug);
  if (!feature) notFound();

  const workspace = (
    <ConsoleShell
      reportHistoryAction={<Link href="/reports" className="workspaceHistoryLink">Reports</Link>}
    >
      <FeatureWorkspace feature={feature} />
    </ConsoleShell>
  );

  return isRestrictedFeatureSlug(feature.slug)
    ? <FeatureAccessGate featureTitle={feature.title}>{workspace}</FeatureAccessGate>
    : workspace;
}
