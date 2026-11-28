"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Lock, Upload } from "lucide-react";
import styles from "@/components/public-ui.module.css";

export function HarvestHero({
  slug,
  uploadsOpen,
}: {
  slug: string;
  uploadsOpen: boolean;
}) {
  const heroRef = useRef<HTMLElement>(null);
  const [showFloatingUpload, setShowFloatingUpload] = useState(false);
  const uploadHref = `/events/${slug}/upload`;

  useEffect(() => {
    const hero = heroRef.current;
    if (!hero || !("IntersectionObserver" in window)) return;

    const observer = new IntersectionObserver(([entry]) => {
      setShowFloatingUpload(
        !entry.isIntersecting && entry.boundingClientRect.top < 0
      );
    });
    observer.observe(hero);

    return () => observer.disconnect();
  }, []);

  return (
    <>
      <header ref={heroRef} className={styles.harvestHero}>
        <div className={styles.harvestTopbar}>
          <div className={styles.harvestBrand}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/harvest-2026/church-emblem.webp"
              alt="BNJCC church emblem"
              width={176}
              height={176}
              className={styles.harvestEmblem}
              fetchPriority="high"
            />
            <span className={styles.harvestBrandText}>
              <strong>BNJCC</strong>
              <span>Media Gallery</span>
            </span>
          </div>

          {uploadsOpen ? (
            <Link
              href={uploadHref}
              className={styles.harvestUpload}
              aria-label="Upload photographs"
            >
              <Upload size={20} strokeWidth={2} aria-hidden="true" />
              <span>Upload</span>
            </Link>
          ) : (
            <span
              className={`${styles.harvestUpload} ${styles.harvestUploadClosed}`}
              aria-disabled="true"
            >
              <Lock size={18} strokeWidth={2} aria-hidden="true" />
              <span>Uploads Closed</span>
            </span>
          )}
        </div>

        <div className={styles.harvestHeading}>
          <h1 className={styles.harvestTitle}>2026 Annual Harvest Gallery</h1>
          <p className={styles.harvestTheme}>
            Theme: Help from Zion <span aria-hidden="true">|</span> Psalm 20:2
          </p>
        </div>
      </header>

      {uploadsOpen && showFloatingUpload && (
        <Link
          href={uploadHref}
          className={`${styles.harvestUpload} ${styles.floatingUpload}`}
          aria-label="Upload photographs"
        >
          <Upload size={19} strokeWidth={2} aria-hidden="true" />
          <span>Upload</span>
        </Link>
      )}
    </>
  );
}
