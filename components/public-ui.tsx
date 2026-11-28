import type { CSSProperties, ReactNode } from "react";
import { Cormorant_Garamond, Great_Vibes, Manrope } from "next/font/google";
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

const calligraphy = Great_Vibes({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-harvest-calligraphy",
  display: "swap",
});

type PublicSurfaceProps = {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  "data-event-theme"?: string;
};

export function PublicSurface({
  children,
  className,
  style,
  "data-event-theme": eventTheme,
}: PublicSurfaceProps) {
  return (
    <div
      className={[
        styles.site,
        heading.variable,
        body.variable,
        calligraphy.variable,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={style}
      data-event-theme={eventTheme}
    >
      {children}
    </div>
  );
}

export function PublicSite({ children }: { children: ReactNode }) {
  return (
    <PublicSurface>
      <a href="#main-content" className={styles.skipLink}>Skip to content</a>
      {children}
    </PublicSurface>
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

export function PublicLoading({ label = "Loading galleries" }: { label?: string }) {
  return (
    <main id="main-content" className={styles.main} aria-busy="true" aria-label={label}>
      <span className="sr-only" role="status">{label}…</span>
      <div className={styles.skeletonHeading} />
      <div className={styles.skeletonPhoto} />
    </main>
  );
}
