"use client";

import { useState } from "react";
import { AdminAlbumManager } from "@/components/admin/admin-album-manager";
import { AdminPhotoManager } from "@/components/admin/admin-photo-manager";
import type { EventAlbumSummary } from "@/services/albums";
import type { AdminPhotoItem } from "@/services/photos";

export function AdminMediaManager({
  eventId,
  eventSlug,
  eventName,
  initialCoverPhotoId,
  initialPhotos,
  initialNextCursor,
  initialAlbums,
}: {
  eventId: string;
  eventSlug: string;
  eventName: string;
  initialCoverPhotoId: string | null;
  initialPhotos: AdminPhotoItem[];
  initialNextCursor: string | null;
  initialAlbums: EventAlbumSummary[];
}) {
  const [albumState, setAlbumState] = useState({
    source: initialAlbums,
    albums: initialAlbums,
  });

  // Re-sync with server data after router.refresh() re-renders this client tree.
  if (albumState.source !== initialAlbums) {
    setAlbumState({ source: initialAlbums, albums: initialAlbums });
  }

  function updateAlbums(nextAlbums: EventAlbumSummary[]) {
    setAlbumState({ source: albumState.source, albums: nextAlbums });
  }

  return (
    <>
      <AdminAlbumManager
        eventId={eventId}
        albums={albumState.albums}
        onAlbumsChange={updateAlbums}
      />

      <AdminPhotoManager
        eventId={eventId}
        eventSlug={eventSlug}
        eventName={eventName}
        initialCoverPhotoId={initialCoverPhotoId}
        initialPhotos={initialPhotos}
        initialNextCursor={initialNextCursor}
        albums={albumState.albums}
        onAlbumsChange={updateAlbums}
      />
    </>
  );
}
