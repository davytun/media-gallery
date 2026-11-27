import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowLeft } from "lucide-react";
import { AdminAuthGate } from "@/components/admin/admin-shell";
import { EventForm } from "@/components/admin/event-form";

async function NewEventContent() {
  await connection();
  return (
    <AdminAuthGate>
      <div className="flex flex-col gap-2">
        <Link
          href="/admin/events"
          className="inline-flex w-fit items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Events
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Create Event</h1>
      </div>
      <EventForm mode="create" />
    </AdminAuthGate>
  );
}

export default function NewEventPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-4xl p-6">
          <div className="h-64 animate-pulse rounded-xl bg-muted" />
        </main>
      }
    >
      <NewEventContent />
    </Suspense>
  );
}
