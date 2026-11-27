import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Calendar, Images, Plus } from "lucide-react";
import { AdminAuthGate } from "@/components/admin/admin-shell";
import { formatEventDate } from "@/components/public-shell";
import { buttonVariants } from "@/components/ui/button";
import { listAllEvents } from "@/services/events";
import { getAdminStats } from "@/services/photos";

async function AdminOverviewContent() {
  await connection();
  const [stats, events] = await Promise.all([getAdminStats(), listAllEvents()]);

  const statCards = [
    { label: "Total Events", value: stats.total_events },
    { label: "Total Photos", value: stats.total_photos },
    { label: "Published", value: stats.approved_photos },
    { label: "Suspended", value: stats.suspended_photos },
    { label: "Failed", value: stats.failed_photos },
  ];

  return (
    <AdminAuthGate>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Dashboard Overview
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage church events, review submissions, and configure uploads.
          </p>
        </div>
        <Link href="/admin/events/new" className={buttonVariants()}>
          <Plus className="mr-1.5 h-4 w-4" />
          New Event
        </Link>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {statCards.map((card) => (
          <div
            key={card.label}
            className="flex flex-col gap-1 rounded-xl border bg-card p-4"
          >
            <span className="text-xs text-muted-foreground">{card.label}</span>
            <span className="text-2xl font-semibold tracking-tight">
              {card.value}
            </span>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight">Events</h2>
          <Link
            href="/admin/events"
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            View all
          </Link>
        </div>

        {events.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card py-12 text-center">
            <Images className="h-9 w-9 text-muted-foreground/60" />
            <p className="text-sm font-medium">No events created yet</p>
            <Link
              href="/admin/events/new"
              className={buttonVariants({ size: "sm" })}
            >
              Create your first event
            </Link>
          </div>
        ) : (
          <div className="divide-y rounded-xl border bg-card">
            {events.slice(0, 8).map((event) => (
              <div
                key={event.id}
                className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/events/${event.id}`}
                      className="font-medium hover:underline"
                    >
                      {event.name}
                    </Link>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        event.status === "published"
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {event.status}
                    </span>
                    {event.suspended_photos > 0 && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                        {event.suspended_photos} suspended
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {formatEventDate(event.event_date)}
                    </span>
                    <span>•</span>
                    <span>{event.approved_photos} published</span>
                    <span>•</span>
                    <span>
                      Uploads {event.uploads_enabled ? "open" : "closed"}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/admin/events/${event.id}/photos`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    Photos ({event.total_photos})
                  </Link>
                  <Link
                    href={`/admin/events/${event.id}`}
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                  >
                    Edit
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </AdminAuthGate>
  );
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-6xl p-6">
          <div className="h-48 animate-pulse rounded-xl bg-muted" />
        </main>
      }
    >
      <AdminOverviewContent />
    </Suspense>
  );
}
