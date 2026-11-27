import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft, ExternalLink, Images } from "lucide-react";
import { AdminAuthGate } from "@/components/admin/admin-shell";
import { EventForm } from "@/components/admin/event-form";
import { buttonVariants } from "@/components/ui/button";
import { AppError } from "@/lib/errors";
import { uuidSchema } from "@/lib/validation";
import { getAdminEventById } from "@/services/events";

async function EditEventContent({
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

  return (
    <AdminAuthGate>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-2">
          <Link
            href="/admin/events"
            className="inline-flex w-fit items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground sm:text-sm"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Events
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">
            {event.name}
          </h1>
          <p className="text-xs text-muted-foreground">
            {event.total_photos} total • {event.approved_photos} published •{" "}
            {event.suspended_photos} suspended • {event.failed_photos} failed
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href={`/admin/events/${event.id}/photos`}
            className={buttonVariants({ size: "sm" })}
          >
            <Images className="mr-1.5 h-4 w-4" />
            Manage Photos
          </Link>
          {event.status === "published" && (
            <Link
              href={`/events/${event.slug}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ExternalLink className="mr-1.5 h-4 w-4" />
              View Public Gallery
            </Link>
          )}
        </div>
      </div>

      <EventForm mode="edit" initialEvent={event} />
    </AdminAuthGate>
  );
}

export default function EditEventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-4xl p-6">
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </main>
      }
    >
      <EditEventContent params={params} />
    </Suspense>
  );
}
