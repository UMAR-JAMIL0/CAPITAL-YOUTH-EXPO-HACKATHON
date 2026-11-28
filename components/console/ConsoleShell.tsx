"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import styles from "./ConsoleShell.module.css";

const WORKSPACE_ITEMS = [
  { href: "/dashboard", label: "Overview", detail: "Dashboard", keywords: "overview stats" },
  { href: "/claims", label: "Claims", detail: "Claim verification", keywords: "sources evidence" },
  { href: "/accounts", label: "Accounts", detail: "Account behavior", keywords: "automation" },
  { href: "/network", label: "Network Map", detail: "Coordination graph", keywords: "amplification" },
  { href: "/trend-boost", label: "Trend & Boost", detail: "Trend and post amplification", keywords: "coordination" },
  { href: "/narrative", label: "Narrative Radar", detail: "Narrative evolution", keywords: "" },
  { href: "/visual-forensics", label: "Visual Forensics", detail: "Deepfake and image reuse", keywords: "media" },
  { href: "/reports", label: "Reports", detail: "Saved investigations", keywords: "history" },
] as const;

export type ConsoleShellProps = {
  children: ReactNode;
  eyebrow?: string;
  title?: string;
  description?: string;
  actions?: ReactNode;
  reportHistoryAction?: ReactNode;
};

function isCurrentRoute(pathname: string, href: string): boolean {
  return href === "/" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export default function ConsoleShell({
  children,
  eyebrow,
  title,
  description,
  actions,
  reportHistoryAction,
}: ConsoleShellProps) {
  const pathname = usePathname();
  const [health, setHealth] = useState<"checking" | "online" | "degraded">("checking");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const matches = useMemo(() => {
    const value = query.trim().toLowerCase();
    return value
      ? WORKSPACE_ITEMS.filter((item) => (item.label + " " + item.detail + " " + item.keywords).toLowerCase().includes(value)).slice(0, 5)
      : [];
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/health", { cache: "no-store" })
      .then((response) => {
        if (!cancelled) setHealth(response.ok ? "online" : "degraded");
      })
      .catch(() => {
        if (!cancelled) setHealth("degraded");
      });
    return () => { cancelled = true; };
  }, []);

  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#console-content">
        Skip to content
      </a>

      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.topline}>
            <Link className={styles.brand} href="/dashboard" aria-label="BEWARE overview">
              <span className={styles.brandMark} aria-hidden="true">
                <Image src="/favicon.svg" alt="" width={38} height={38} priority />
              </span>
              <span className={styles.brandCopy}>
                <strong>BEWARE</strong>
                <span>See the Patterns. Expose the Manipulation.</span>
              </span>
            </Link>

            <div className={styles.globalSearch}>
              <span className={styles.searchMark} aria-hidden="true">⌕</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 120)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setQuery("");
                    setSearchOpen(false);
                    event.currentTarget.blur();
                  }
                }}
                type="search"
                placeholder="Search feature modules"
                aria-label="Search feature modules"
                aria-expanded={searchOpen && matches.length > 0}
                aria-controls="feature-search-results"
                autoComplete="off"
              />
              {searchOpen && query.trim() && (
                <div className={styles.searchResults} id="feature-search-results" role="listbox" aria-label="Matching feature modules">
                  {matches.length ? matches.map((feature) => (
                    <Link
                      className={styles.searchResult}
                      href={feature.href}
                      key={feature.href}
                      role="option"
                      onMouseDown={() => { setQuery(""); setSearchOpen(false); }}
                    >
                      <span>{feature.label}</span><small>{feature.detail}</small>
                    </Link>
                  )) : <p className={styles.noSearchResults}>No matching feature modules.</p>}
                </div>
              )}
            </div>

            <div className={styles.headerActions}>
              <span className={styles.healthStatus} data-state={health}>
                <i aria-hidden="true" />
                {health === "checking" ? "Checking services" : health === "online" ? "Services available" : "Service degraded"}
              </span>
              {reportHistoryAction}
              {actions}
            </div>
          </div>

          <nav className={styles.navigation} aria-label="BEWARE modules">
            <div className={styles.navigationTrack}>
              {WORKSPACE_ITEMS.map((item) => {
                const active = isCurrentRoute(pathname, item.href);
                return (
                  <Link
                    className={`${styles.navItem} ${active ? styles.active : ""}`}
                    href={item.href}
                    key={item.href}
                    aria-current={active ? "page" : undefined}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </nav>
        </div>
      </header>

      <main className={styles.content} id="console-content" tabIndex={-1}>
        {(eyebrow || title || description) && (
          <div className={styles.pageHeading}>
            <div>
              {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
              {title && <h1 className={styles.title}>{title}</h1>}
              {description && <p className={styles.description}>{description}</p>}
            </div>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
