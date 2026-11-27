import type { ReactNode } from "react";
import { Cormorant_Garamond, Manrope } from "next/font/google";
import { Images } from "lucide-react";
import styles from "./public-ui.module.css";

const heading = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-public-heading",
  display: "swap",
});

const body = Manrope({
  subsets: ["latin"],
  variable: "--font-public-body",
  display: "swap",
});

export function PublicSite({ children }: { children: ReactNode }) {
  return (
    <div className={`${styles.site} ${heading.variable} ${body.variable}`}>
      <a href="#main-content" className={styles.skipLink}>Skip to content</a>
      {children}
    </div>
  );
}

export function PublicEmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.emptyState}>
      <Images size={28} strokeWidth={1.5} aria-hidden="true" />
      <h2>{title}</h2>
      <div>{children}</div>
    </section>
  );
}

export function PublicLoading() {
  return (
    <main id="main-content" className={styles.main} aria-busy="true" aria-label="Loading event galleries">
      <span className="sr-only" role="status">Loading galleries…</span>
      <div className={styles.skeletonHeading} />
      <div className={styles.skeletonPhoto} />
    </main>
  );
}
