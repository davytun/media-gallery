import Link from "next/link";
import { redirect } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { ArrowUpRight } from "lucide-react";
import { getAdminSession } from "@/lib/auth";

export async function AdminAuthGate({
  children,
}: {
  children: React.ReactNode;
}) {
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
        <div className="flex items-center gap-3">
          <Link href="/" className="text-sm underline">
            Return to Gallery
          </Link>
          <UserButton />
        </div>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-muted/20">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              href="/admin"
              className="flex items-center gap-2 text-sm font-semibold tracking-tight"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/bnjcc-logo.png" alt="BNJCC logo" className="h-6 w-6 rounded-full object-contain" />
              <span>BNJCC Admin</span>
            </Link>
            <nav className="flex items-center gap-4 text-sm text-muted-foreground">
              <Link
                href="/admin"
                className="transition-colors hover:text-foreground"
              >
                Overview
              </Link>
              <Link
                href="/admin/events"
                className="transition-colors hover:text-foreground"
              >
                Events
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="hidden items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground sm:inline-flex"
            >
              Public Site
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            <UserButton />
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
