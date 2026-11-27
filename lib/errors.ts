import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth";

export class AppError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "AppError";
    this.status = status;
  }
}

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof AppError || err instanceof AuthError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }

  console.error("Unhandled API error:", err);
  return NextResponse.json(
    { error: "Internal server error" },
    { status: 500 }
  );
}
