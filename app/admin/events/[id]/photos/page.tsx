import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft, Settings } from "lucide-react";
import { AdminMediaManager } from "@/components/admin/admin-media-manager";
import { AdminAuthGate } from "@/components/admin/admin-shell";
import { buttonVariants } from "@/components/ui/button";
import { AppError } from "@/lib/errors";
import { uuidSchema } from "@/lib/validation";
import { listEventAlbums } from "@/services/albums";
import { getAdminEventById } from "@/services/events";
import { getAdminEventPhotos } from "@/services/photos";

async function AdminEventPhotosContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    notFound();
  }

  let event;
  try {
    event = await getAdminEventById(parsedId.data);
  } catch (err) {
    if (err instanceof AppError && err.status === 404) {
      notFound();
    }
    throw err;
  }

  const initialPhotos = await getAdminEventPhotos({
    eventId: event.id,
    limit: 24,
  });
  const albums = await listEventAlbums(event.id);

  return (
    <AdminAuthGate>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-2">
          <Link
            href={`/admin/events/${event.id}`}
            className="inline-flex w-fit items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground sm:text-sm"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Event Details
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">
            Photographs — {event.name}
          </h1>
          <p className="text-xs text-muted-foreground">
            Manage activity albums, assign photographs, correct capture times,
            suspend or restore items, set the event cover, or upload directly.
          </p>
        </div>

        <Link
          href={`/admin/events/${event.id}`}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Settings className="mr-1.5 h-4 w-4" />
          Event Settings
        </Link>
      </div>

      <AdminMediaManager
        eventId={event.id}
        eventSlug={event.slug}
        eventName={event.name}
        initialCoverPhotoId={event.cover_photo_id}
        initialPhotos={initialPhotos.items}
        initialNextCursor={initialPhotos.nextCursor}
        initialAlbums={albums}
      />
    </AdminAuthGate>
  );
}

export default function AdminEventPhotosPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-6xl p-6">
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </main>
      }
    >
      <AdminEventPhotosContent params={params} />
    </Suspense>
  );
}
