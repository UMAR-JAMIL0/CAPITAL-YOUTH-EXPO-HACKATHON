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

  return (
    <ConsoleShell
      reportHistoryAction={<Link href="/reports" className="workspaceHistoryLink">Reports</Link>}
    >
      {isRestrictedFeatureSlug(feature.slug)
        ? <FeatureAccessGate featureTitle={feature.title}><FeatureWorkspace feature={feature} /></FeatureAccessGate>
        : <FeatureWorkspace feature={feature} />}
    </ConsoleShell>
  );
}
