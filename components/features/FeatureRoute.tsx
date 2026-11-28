import Link from "next/link";
import { notFound } from "next/navigation";
import FeatureWorkspace from "./FeatureWorkspace.tsx";
import ConsoleShell from "../console/ConsoleShell.tsx";
import { findFeature } from "../../lib/features/catalog.ts";

export default function FeatureRoute({ slug }: { slug: string }) {
  const feature = findFeature(slug);
  if (!feature) notFound();

  return (
    <ConsoleShell
      reportHistoryAction={<Link href="/reports" className="workspaceHistoryLink">Reports</Link>}
    >
      <FeatureWorkspace feature={feature} />
    </ConsoleShell>
  );
}
