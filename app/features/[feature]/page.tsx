import { notFound } from "next/navigation";
import Link from "next/link";
import FeatureWorkspace from "../../../components/features/FeatureWorkspace.tsx";
import ConsoleShell from "../../../components/console/ConsoleShell.tsx";
import { FEATURE_CATALOG, findFeature } from "../../../lib/features/catalog.ts";
import styles from "./page.module.css";

export function generateStaticParams() {
  return FEATURE_CATALOG.map(({ slug }) => ({ feature: slug }));
}

export default async function FeaturePage({ params }: { params: Promise<{ feature: string }> }) {
  const { feature: slug } = await params;
  const feature = findFeature(slug);
  if (!feature) notFound();

  return (
    <ConsoleShell
      reportHistoryAction={<Link className={styles.historyLink} href="/#saved-reports">Report history</Link>}
    >
      <FeatureWorkspace feature={feature} />
    </ConsoleShell>
  );
}
