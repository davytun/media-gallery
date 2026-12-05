"use client";

import { useCallback, useState } from "react";
import { EventGallery } from "@/components/gallery/event-gallery";
import { HarvestHero } from "@/components/event-experience/harvest-hero";
import { PhotoUploadSheet } from "@/components/upload/photo-upload-sheet";
import type { UploadBatchResult } from "@/components/upload/photo-uploader";
import type { AlbumFilterItem } from "@/services/albums";
import type { PublicPhotoItem } from "@/services/photos";
import styles from "@/components/public-ui.module.css";

export function HarvestGalleryExperience({
  slug,
  eventName,
  uploadsOpen,
  initialPhotos,
  initialNextCursor,
  albums = [],
}: {
  slug: string;
  eventName: string;
  uploadsOpen: boolean;
  initialPhotos: PublicPhotoItem[];
  initialNextCursor: string | null;
  albums?: AlbumFilterItem[];
}) {
  const [uploadOpen, setUploadOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const openUpload = useCallback(() => setUploadOpen(true), []);
  const closeUpload = useCallback(() => setUploadOpen(false), []);
  const handleBatchComplete = useCallback((result: UploadBatchResult) => {
    if (result.completedCount > 0) {
      setRefreshSignal((value) => value + 1);
    }
  }, []);

  return (
    <>
      <HarvestHero
        uploadsOpen={uploadsOpen}
        uploadOpen={uploadOpen}
        lightboxOpen={lightboxOpen}
        onUpload={openUpload}
      />
      <section
        className={styles.harvestGallerySection}
        aria-label="Event photographs"
      >
        <EventGallery
          slug={slug}
          initialPhotos={initialPhotos}
          initialNextCursor={initialNextCursor}
          uploadsOpen={uploadsOpen}
          albums={albums}
          onUpload={uploadsOpen ? openUpload : undefined}
          onLightboxChange={setLightboxOpen}
          refreshSignal={refreshSignal}
        />
      </section>
      {uploadsOpen && (
        <PhotoUploadSheet
          open={uploadOpen}
          slug={slug}
          eventName={eventName}
          onClose={closeUpload}
          onBatchComplete={handleBatchComplete}
        />
      )}
    </>
  );
}
