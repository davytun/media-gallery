import Link from "next/link";
import { ArrowUpRight, Camera } from "lucide-react";
import styles from "./public-ui.module.css";

export function PublicHeader() {
  return (
    <header className={styles.header}>
      <div className={`${styles.container} ${styles.headerInner}`}>
        <Link
          href="/"
          className={styles.wordmark}
          aria-label="BNJCC Media Gallery home"
        >
          <Camera className={styles.brandIcon} strokeWidth={1.5} aria-hidden="true" />
          <span><span className={styles.brandName}>BNJCC</span><span className={styles.brandSubtitle}>Media Gallery</span></span>
        </Link>
        <nav className={styles.nav} aria-label="Main navigation">
          <Link
            href="/events"
          >
            Galleries <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
          <Link
            href="/admin"
            className={styles.navAdmin}
          >
            Admin
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className={styles.footer}>
      <div className={`${styles.container} ${styles.footerInner}`}>
        <div>
          <p className={styles.footerName}>Our church. Our memories.</p>
          <p className={styles.footerCopy}>Cathedral of Blessed New Jerusalem Church of Christ<br />34, Kuto Road, Kuto, Abeokuta, Ogun State.</p>
        </div>
        <div>
          <p className={styles.footerCopy}>Need a photograph removed? Use Report in the photo preview or contact a church administrator.</p>
          <p className={styles.footerCopy}>© 2026 BNJCC Media Gallery. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}

export function formatEventDate(dateStr: string): string {
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}
