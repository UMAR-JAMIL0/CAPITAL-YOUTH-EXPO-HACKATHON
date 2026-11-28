"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FEATURE_CATALOG } from "../../lib/features/catalog.ts";
import styles from "./WorkspaceNavigation.module.css";

export default function WorkspaceNavigation() {
  const pathname = usePathname();

  return (
    <nav className={styles.navigation} aria-label="Investigation features">
      <Link className={`${styles.item} ${pathname === "/" ? styles.active : ""}`} href="/" aria-current={pathname === "/" ? "page" : undefined}>
        Overview
      </Link>
      {FEATURE_CATALOG.map((feature) => {
        const href = `/features/${feature.slug}`;
        const active = pathname === href;
        return (
          <Link className={`${styles.item} ${active ? styles.active : ""}`} href={href} key={feature.slug} aria-current={active ? "page" : undefined}>
            {feature.label}
          </Link>
        );
      })}
    </nav>
  );
}
