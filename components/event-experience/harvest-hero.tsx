"use client";

import { useEffect, useRef, useState } from "react";
import localFont from "next/font/local";
import { Lock, Upload } from "lucide-react";
import styles from "@/components/public-ui.module.css";

const harvestCalligraphy = localFont({
  src: "../../public/font/Bellissima.ttf",
  weight: "400",
  display: "swap",
  variable: "--font-harvest-calligraphy",
  fallback: ["Brush Script MT", "Segoe Script", "cursive"],
  adjustFontFallback: false,
});

export function HarvestHero({
  uploadsOpen,
  uploadOpen,
  lightboxOpen,
  onUpload,
}: {
  uploadsOpen: boolean;
  uploadOpen: boolean;
  lightboxOpen: boolean;
  onUpload: () => void;
}) {
  return (
    <>
      <header className={styles.harvestHero}>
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
          <h1
            className={`${styles.harvestTitle} ${harvestCalligraphy.variable}`}
          >
            2026 Annual Harvest Gallery
          </h1>
          <p className={styles.harvestTheme}>
            Theme: Help from Zion <span aria-hidden="true">|</span> Psalm 20:2
          </p>
        </div>
      </header>

      {uploadsOpen && !uploadOpen && !lightboxOpen && (
        <FloatingUploadButton onUpload={onUpload} />
      )}
    </>
  );
}

function FloatingUploadButton({ onUpload }: { onUpload: () => void }) {
  const lastScrollY = useRef(0);
  const scrollFrame = useRef<number | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    lastScrollY.current = window.scrollY;

    function handleScroll() {
      if (scrollFrame.current !== null) return;
      scrollFrame.current = window.requestAnimationFrame(() => {
        scrollFrame.current = null;
        const currentScrollY = window.scrollY;
        const distance = currentScrollY - lastScrollY.current;

        if (Math.abs(distance) < 8) return;
        setCollapsed(distance > 0);
        lastScrollY.current = currentScrollY;
      });
    }

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (scrollFrame.current !== null) {
        window.cancelAnimationFrame(scrollFrame.current);
        scrollFrame.current = null;
      }
    };
  }, []);

  return (
    <button
      type="button"
      onClick={onUpload}
      className={`${styles.floatingUpload} ${collapsed ? styles.floatingUploadCollapsed : ""
        }`}
      data-upload-trigger="floating"
      aria-label="Add photos"
      aria-haspopup="dialog"
    >
      <Upload size={20} strokeWidth={2} aria-hidden="true" />
      <span className={styles.floatingUploadLabel} aria-hidden="true">
        Add photos
      </span>
    </button>
  );
}
