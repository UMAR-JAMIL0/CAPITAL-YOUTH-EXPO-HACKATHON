import { notFound } from "next/navigation";
import FeatureWorkspace from "../../../components/features/FeatureWorkspace.tsx";
import WorkspaceNavigation from "../../../components/navigation/WorkspaceNavigation.tsx";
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
    <main className={styles.appShell}>
      <header className={styles.topBar}>
        <a className={styles.brand} href="/" aria-label="X Integrity Investigation home">
          <span className={styles.brandMark} aria-hidden="true">XI</span>
          <span>X Integrity</span>
        </a>
        <span className={styles.topBarMeta}>INVESTIGATION TOOLKIT</span>
      </header>
      <WorkspaceNavigation />
      <FeatureWorkspace feature={feature} />
    </main>
  );
}
