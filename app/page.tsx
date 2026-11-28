import Image from "next/image";
import Link from "next/link";
import styles from "./page.module.css";

const modules = [
  {
    href: "/claims",
    title: "Claims",
    description: "Review claims alongside cited source evidence.",
    glyph: "glyphClaims",
  },
  {
    href: "/accounts",
    title: "Accounts",
    description: "Assess account behavior from observed public activity.",
    glyph: "glyphAccount",
  },
  {
    href: "/network",
    title: "Network Map",
    description: "Explore sampled relationships and evidence clusters.",
    glyph: "glyphNetwork",
  },
  {
    href: "/trend-boost",
    title: "Trend & Boost",
    description: "Compare broad trend signals with post amplification.",
    glyph: "glyphTrend",
  },
  {
    href: "/narrative",
    title: "Narrative Radar",
    description: "Track observed narrative changes across snapshots.",
    glyph: "glyphNarrative",
  },
  {
    href: "/visual-forensics",
    title: "Visual Forensics",
    description: "Review media authenticity signals and image reuse matches.",
    glyph: "glyphVisual",
  },
] as const;

export const metadata = {
  title: "BEWARE | See the Patterns. Expose the Manipulation.",
  description: "Investigate public X posts with evidence-backed claim, account, narrative, network, and media analysis.",
};

export default function HomePage() {
  return (
    <main className={styles.page}>
      <section className={styles.hero} aria-labelledby="welcome-heading">
        <Image
          className={styles.heroImage}
          src="/brand/world-map-forest.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
        />
        <div className={styles.heroShade} aria-hidden="true" />

        <header className={styles.header}>
          <Link className={styles.brand} href="/" aria-label="BEWARE home">
            <Image className={styles.brandIcon} src="/favicon.svg" alt="" width={46} height={46} />
            <span>
              <span className={styles.wordmark}><span>B</span>E<span>W</span>ARE</span>
              <span className={styles.brandTagline}>See the Patterns. Expose the Manipulation.</span>
            </span>
          </Link>
          <Link className={styles.headerLink} href="/dashboard">
            Open workspace <span className={styles.arrow} aria-hidden="true">&#8594;</span>
          </Link>
        </header>

        <div className={styles.heroBody}>
          <div className={styles.scanGraphic} aria-hidden="true">
            <span className={styles.scanBeam} />
            <span className={styles.scanPoint} />
          </div>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>Evidence-led social investigation</p>
            <h1 className={styles.heroTitle} id="welcome-heading">
              See the patterns.<br />
              <span>Expose the manipulation.</span>
            </h1>
            <p className={styles.heroDescription}>
              Investigate public posts through claims, account behavior, narrative shifts, network signals, and visual forensics. Each finding stays tied to its available evidence.
            </p>
            <Link className={styles.primaryLink} href="/dashboard">
              Start an investigation <span className={styles.arrow} aria-hidden="true">&#8594;</span>
            </Link>
          </div>
        </div>
      </section>

      <section className={styles.moduleSection} aria-labelledby="modules-heading">
        <div className={styles.moduleHeading}>
          <div>
            <p>Investigation modules</p>
            <h2 id="modules-heading">Follow the evidence</h2>
          </div>
          <Link href="/reports">Open saved reports <span aria-hidden="true">&#8594;</span></Link>
        </div>
        <div className={styles.moduleGrid}>
          {modules.map((module) => (
            <Link className={styles.moduleLink} href={module.href} key={module.href}>
              <span className={`${styles.moduleGlyph} ${styles[module.glyph]}`} aria-hidden="true" />
              <span className={styles.moduleCopy}>
                <strong>{module.title}</strong>
                <span>{module.description}</span>
              </span>
              <span className={styles.arrow} aria-hidden="true">&#8594;</span>
            </Link>
          ))}
        </div>
      </section>

      <footer className={styles.footer}>
        <span>BEWARE · Social integrity investigation</span>
        <span>Assessments describe observed signals in available samples.</span>
      </footer>
    </main>
  );
}
