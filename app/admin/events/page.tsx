import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Calendar, Camera, Plus } from "lucide-react";
import { AdminAuthGate } from "@/components/admin/admin-shell";
import { formatEventDate } from "@/components/public-shell";
import { buttonVariants } from "@/components/ui/button";
import { listAllEvents } from "@/services/events";

async function AdminEventsContent() {
  await connection();
  const events = await listAllEvents();

  return (
    <AdminAuthGate>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Events</h1>
          <p className="text-sm text-muted-foreground">
            Create, publish, and configure upload controls for church events.
          </p>
        </div>
        <Link href="/admin/events/new" className={buttonVariants()}>
          <Plus className="mr-1.5 h-4 w-4" />
          Create Event
        </Link>
      </div>

      {events.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card py-16 text-center">
          <Camera className="h-10 w-10 text-muted-foreground/60" />
          <p className="text-sm font-medium">No events found</p>
          <Link
            href="/admin/events/new"
            className={buttonVariants({ size: "sm" })}
          >
            Create Event
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((event) => (
            <div
              key={event.id}
              className="flex flex-col overflow-hidden rounded-xl border bg-card"
            >
              <div className="aspect-[16/9] w-full bg-muted">
                {event.cover_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={event.cover_url}
                    alt={event.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground/50">
                    <Camera className="h-8 w-8" />
                  </div>
                )}
              </div>

              <div className="flex flex-1 flex-col gap-3 p-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <Calendar className="h-3.5 w-3.5" />
                    {formatEventDate(event.event_date)}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-medium ${
                      event.status === "published"
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {event.status}
                  </span>
                </div>

                <div>
                  <h2 className="font-semibold tracking-tight">{event.name}</h2>
                  <p className="font-mono text-xs text-muted-foreground">
                    /{event.slug}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span>{event.approved_photos} published</span>
                  <span>•</span>
                  <span>{event.suspended_photos} suspended</span>
                  <span>•</span>
                  <span>{event.failed_photos} failed</span>
                </div>

                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  <Link
                    href={`/admin/events/${event.id}/photos`}
                    className={buttonVariants({
                      variant: "default",
                      size: "sm",
                      className: "flex-1",
                    })}
                  >
                    Manage Photos
                  </Link>
                  <Link
                    href={`/admin/events/${event.id}`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    Edit
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </AdminAuthGate>
  );
}

export default function AdminEventsPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-6xl p-6">
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </main>
      }
    >
      <AdminEventsContent />
    </Suspense>
  );
}
