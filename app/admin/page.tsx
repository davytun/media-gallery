import { Suspense } from "react";
import { UserButton } from "@clerk/nextjs";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";

async function AdminContent() {
  const { userId, isAdmin } = await getAdminSession();

  if (!userId) {
    redirect("/sign-in");
  }

  if (!isAdmin) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-2xl font-semibold">Access Denied</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          Your account (<code className="font-mono">{userId}</code>) is not
          authorized to access the administration dashboard. Add your Clerk
          user ID to <code className="font-mono">ADMIN_USER_IDS</code>.
        </p>
        <UserButton />
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 p-6">
      <header className="flex items-center justify-between border-b pb-4">
        <div>
          <h1 className="text-2xl font-semibold">BNJCC Admin Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Authorized administrator: <code className="font-mono">{userId}</code>
          </p>
        </div>
        <UserButton />
      </header>
      <section className="rounded-lg border p-6 text-sm text-muted-foreground">
        Phase 1 setup complete. Event and photograph management will be added in
        subsequent phases.
      </section>
    </main>
  );
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center p-6 text-sm text-muted-foreground">
          Loading admin dashboard...
        </main>
      }
    >
      <AdminContent />
    </Suspense>
  );
}
