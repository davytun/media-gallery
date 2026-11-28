"use client";

import { useEffect, useRef, useState } from "react";
import { Lock, Upload } from "lucide-react";
import styles from "@/components/public-ui.module.css";

export function HarvestHero({
  uploadsOpen,
  uploadOpen,
  onUpload,
}: {
  uploadsOpen: boolean;
  uploadOpen: boolean;
  onUpload: () => void;
}) {
  const heroRef = useRef<HTMLElement>(null);
  const [showFloatingUpload, setShowFloatingUpload] = useState(false);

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
            <button
              type="button"
              onClick={onUpload}
              className={styles.harvestUpload}
              data-upload-trigger="hero"
              aria-label="Upload photographs"
              aria-haspopup="dialog"
              aria-expanded={uploadOpen}
            >
              <Upload size={20} strokeWidth={2} aria-hidden="true" />
              <span>Upload</span>
            </button>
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

      {uploadsOpen && showFloatingUpload && !uploadOpen && (
        <button
          type="button"
          onClick={onUpload}
          className={`${styles.harvestUpload} ${styles.floatingUpload}`}
          data-upload-trigger="floating"
          aria-label="Upload photographs"
          aria-haspopup="dialog"
          aria-expanded={uploadOpen}
        >
          <Upload size={19} strokeWidth={2} aria-hidden="true" />
          <span>Upload</span>
        </button>
      )}
    </>
  );
}
