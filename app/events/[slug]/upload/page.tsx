import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft, Calendar, Lock } from "lucide-react";
import {
  formatEventDate,
  PublicFooter,
  PublicHeader,
} from "@/components/public-shell";
import { buttonVariants } from "@/components/ui/button";
import { PhotoUploader } from "@/components/upload/photo-uploader";
import { AppError } from "@/lib/errors";
import { getPublishedEventBySlug } from "@/services/events";
import { PublicEmptyState, PublicLoading, PublicSite } from "@/components/public-ui";
import styles from "@/components/public-ui.module.css";

async function UploadPageContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await connection();
  const { slug } = await params;
  let event;
  try {
    event = await getPublishedEventBySlug(slug);
  } catch (err) {
    if (err instanceof AppError && err.status === 404) {
      notFound();
    }
    throw err;
  }

  return (
    <main id="main-content" className={`${styles.main} ${styles.uploadMain}`}>
      <div className="mb-8 flex flex-col gap-4 border-b pb-8">
        <Link
          href={`/events/${event.slug}`}
          className={styles.textLink}
        >
          <ArrowLeft className="h-4 w-4" />
          Back to {event.name}
        </Link>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Calendar className="h-3.5 w-3.5" />
          <span>{formatEventDate(event.event_date)}</span>
        </div>
        <p className={styles.eyebrow}>Contribute to the album</p>
        <h1 className={styles.title}>
          Share your moments.
        </h1>
        <p className="text-base text-muted-foreground">
          Add your photographs from {event.name}. Successfully processed photos appear in the public gallery.
        </p>
      </div>

      {!event.uploads_open ? (
        <PublicEmptyState title="Uploads are closed">
          <Lock className="mx-auto mb-3 h-5 w-5" aria-hidden="true" />
          <p>
            This event is no longer accepting new photograph submissions, but
            you can still browse and download existing photographs.
          </p>
          <Link
            href={`/events/${event.slug}`}
            className={buttonVariants({ variant: "outline", className: "mt-2" })}
          >
            View Gallery
          </Link>
        </PublicEmptyState>
      ) : (
        <PhotoUploader slug={event.slug} eventName={event.name} />
      )}
    </main>
  );
}

export default function EventUploadPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <PublicSite>
      <PublicHeader />
      <Suspense
        fallback={<PublicLoading />}
      >
        <UploadPageContent params={params} />
      </Suspense>
      <PublicFooter />
    </PublicSite>
  );
}
