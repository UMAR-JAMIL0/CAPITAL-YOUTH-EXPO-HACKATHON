"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { FEATURE_CATALOG } from "../../lib/features/catalog.ts";
import styles from "./ConsoleShell.module.css";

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
      ? FEATURE_CATALOG.filter((feature) => (feature.title + " " + feature.label + " " + feature.phase).toLowerCase().includes(value)).slice(0, 5)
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
            <Link className={styles.brand} href="/" aria-label="X Integrity overview">
              <span className={styles.brandMark} aria-hidden="true">X</span>
              <span className={styles.brandCopy}>
                <strong>X Integrity</strong>
                <span>Investigation console</span>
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
                      href={"/features/" + feature.slug}
                      key={feature.slug}
                      role="option"
                      onMouseDown={() => { setQuery(""); setSearchOpen(false); }}
                    >
                      <span>{feature.label}</span><small>{feature.title}</small>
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

          <nav className={styles.navigation} aria-label="Investigation features">
            <div className={styles.navigationTrack}>
              <Link
                className={`${styles.navItem} ${isCurrentRoute(pathname, "/") ? styles.active : ""}`}
                href="/"
                aria-current={isCurrentRoute(pathname, "/") ? "page" : undefined}
              >
                Overview
              </Link>
              {FEATURE_CATALOG.map((feature) => {
                const href = `/features/${feature.slug}`;
                const active = isCurrentRoute(pathname, href);
                return (
                  <Link
                    className={`${styles.navItem} ${active ? styles.active : ""}`}
                    href={href}
                    key={feature.slug}
                    aria-current={active ? "page" : undefined}
                  >
                    {feature.label}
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
