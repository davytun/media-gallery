import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { getAdminUserIds } from "@/lib/env";

export class AuthError extends Error {
  readonly status: 401 | 403;

  constructor(message: string, status: 401 | 403) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

export function isAdminUserId(userId: string | null | undefined): boolean {
  if (!userId) return false;
  return getAdminUserIds().has(userId);
}

export async function getAdminSession(): Promise<{
  userId: string | null;
  isAdmin: boolean;
}> {
  const { userId } = await auth();
  return {
    userId,
    isAdmin: isAdminUserId(userId),
  };
}

export async function requireAdmin(): Promise<{ userId: string }> {
  const { userId, isAdmin } = await getAdminSession();
  if (!userId) {
    throw new AuthError("Authentication required", 401);
  }
  if (!isAdmin) {
    throw new AuthError("Administrator access required", 403);
  }
  return { userId };
}

export async function requireAdminApi(): Promise<
  { userId: string; error?: never } | { userId?: never; error: NextResponse }
> {
  try {
    const { userId } = await requireAdmin();
    return { userId };
  } catch (err) {
    if (err instanceof AuthError) {
      return {
        error: NextResponse.json({ error: err.message }, { status: err.status }),
      };
    }
    return {
      error: NextResponse.json(
        { error: "Authorization check failed" },
        { status: 500 }
      ),
    };
  }
}
