"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./WorkspaceNavigation.module.css";

const items = [
  { href: "/dashboard", label: "Overview" },
  { href: "/claims", label: "Claims" },
  { href: "/accounts", label: "Accounts" },
  { href: "/network", label: "Network Map" },
  { href: "/trend-boost", label: "Trend & Boost" },
  { href: "/narrative", label: "Narrative Radar" },
  { href: "/visual-forensics", label: "Visual Forensics" },
  { href: "/reports", label: "Reports" },
] as const;

export default function WorkspaceNavigation() {
  const pathname = usePathname();

  return (
    <nav className={styles.navigation} aria-label="BEWARE modules">
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            className={`${styles.item} ${active ? styles.active : ""}`}
            href={item.href}
            key={item.href}
            aria-current={active ? "page" : undefined}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
