"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { FEATURE_ACCESS_KEY, isValidFeatureAccessCredentials } from "../../lib/client/feature-access.ts";
import styles from "./FeatureAccessGate.module.css";

export default function FeatureAccessGate({ children, featureTitle }: { children: ReactNode; featureTitle: string }) {
  const [ready, setReady] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    try {
      setUnlocked(window.sessionStorage.getItem(FEATURE_ACCESS_KEY) === "unlocked");
    } catch {
      setUnlocked(false);
    } finally {
      setReady(true);
    }
  }, []);

  function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isValidFeatureAccessCredentials(id, password)) {
      setError("Those credentials do not match. Check the ID and password and try again.");
      return;
    }
    try {
      window.sessionStorage.setItem(FEATURE_ACCESS_KEY, "unlocked");
    } catch {
      setError("Browser session storage is unavailable. Enable it to continue.");
      return;
    }
    setError("");
    setUnlocked(true);
  }

  if (!ready || unlocked) return <>{children}</>;

  return (
    <section className={styles.stage} aria-label={`${featureTitle} access required`}>
      <div className={styles.lockedContent} aria-hidden="true" inert>
        {children}
      </div>
      <div className={styles.backdrop}>
        <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="feature-access-title" aria-describedby="feature-access-description">
          <div className={styles.dialogTop}>
            <span className={styles.lockMark} aria-hidden="true"><span /></span>
            <span className={styles.accessLabel}>RESTRICTED WORKSPACE</span>
            <span className={styles.sessionMark}><i /> SESSION LOCK</span>
          </div>
          <div className={styles.copy}>
            <p className={styles.featureName}>{featureTitle}</p>
            <h1 id="feature-access-title">Access required</h1>
            <p id="feature-access-description">Enter your workspace credentials to continue to this investigation module.</p>
          </div>
          <form className={styles.form} onSubmit={unlock}>
            <label>
              <span>Administrator ID</span>
              <input value={id} onChange={(event) => setId(event.target.value)} autoComplete="username" autoFocus required />
            </label>
            <label>
              <span>Password</span>
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
            </label>
            {error && <p className={styles.error} role="alert">{error}</p>}
            <button type="submit">Unlock workspace <span aria-hidden="true">→</span></button>
          </form>
          <div className={styles.dialogFoot}><span>BEWARE · INVESTIGATION CONSOLE</span><span>Access persists for this tab session</span></div>
        </section>
      </div>
    </section>
  );
}
