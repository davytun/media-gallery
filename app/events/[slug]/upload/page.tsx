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
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-3 border-b pb-6">
        <Link
          href={`/events/${event.slug}`}
          className="inline-flex w-fit items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to {event.name}
        </Link>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Calendar className="h-3.5 w-3.5" />
          <span>{formatEventDate(event.event_date)}</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Upload Photographs — {event.name}
        </h1>
        <p className="text-sm text-muted-foreground">
          Share your photos from this event. All submitted photographs are
          reviewed by an administrator before appearing in the public gallery.
        </p>
      </div>

      {!event.uploads_open ? (
        <section className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <Lock className="h-10 w-10 text-muted-foreground/60" />
          <h2 className="text-lg font-medium">Uploads are closed</h2>
          <p className="max-w-sm text-sm text-muted-foreground">
            This event is no longer accepting new photograph submissions, but
            you can still browse and download existing photographs.
          </p>
          <Link
            href={`/events/${event.slug}`}
            className={buttonVariants({ variant: "outline", className: "mt-2" })}
          >
            View Gallery
          </Link>
        </section>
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
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <Suspense
        fallback={
          <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
            <div className="h-28 animate-pulse rounded-xl bg-muted" />
            <div className="h-56 animate-pulse rounded-xl bg-muted" />
          </main>
        }
      >
        <UploadPageContent params={params} />
      </Suspense>
      <PublicFooter />
    </div>
  );
}
