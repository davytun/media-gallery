import type { CSSProperties, ReactNode } from "react";
import { PublicSurface } from "@/components/public-ui";
import styles from "@/components/public-ui.module.css";
import type { EventTheme } from "./themes";

export function EventExperience({
  children,
  theme,
}: {
  children: ReactNode;
  theme: EventTheme;
}) {
  return (
    <PublicSurface
      style={theme.variables as CSSProperties | undefined}
      data-event-theme={theme.id}
    >
      <a href="#main-content" className={styles.skipLink}>Skip to content</a>
      {children}
    </PublicSurface>
  );
}
