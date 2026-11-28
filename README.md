# BNJCC Media Gallery

A mobile-first collection of standalone, shareable church event photography experiences built with Next.js App Router, TypeScript, Tailwind CSS, and `shadcn/ui`. Each `/events/[slug]` URL is an independent visitor destination; the homepage and event directory are optional discovery surfaces.

## Stack

- **Framework:** Next.js 16 (App Router, Turbopack, `proxy.ts`)
- **Database:** Neon PostgreSQL (`@neondatabase/serverless`)
- **Authentication:** Clerk (`@clerk/nextjs`) with server-side `ADMIN_USER_IDS` allowlist
- **Object Storage:** Cloudflare R2 (private bucket via `@aws-sdk/client-s3` & `@aws-sdk/s3-request-presigner`)
- **Image Processing:** Sharp (`high-quality.jpg`, `preview.webp`, `thumbnail.webp`, EXIF/GPS metadata removal)

## Key Features

- **Standalone Event Experiences (`/events/[slug]`, `/events/[slug]/upload`):**
  - Open a shared event link directly, without passing through the homepage or event directory.
  - View approved photographs with cursor-based pagination, with no shared public header, navigation, footer or Admin link.
  - Full-screen lightbox with desktop keyboard navigation, mobile touch swipe, high-quality downloads (`/api/photos/[id]/download`), and accessible photo reporting (`/api/photos/[id]/report`).
  - Direct-to-R2 multi-photo uploads (JPEG, PNG, WebP up to 20 MB; 20 photos/batch) with consent confirmation, progress bars, retry support, and automatic publication after Sharp validation and processing.
- **Secondary Discovery (`/`, `/events`):**
  - Optional homepage and event directory with the existing public header/footer and links to standalone event experiences.
- **Administration Dashboard (`/admin`, `/admin/events`, `/admin/events/new`, `/admin/events/[id]`, `/admin/events/[id]/photos`):**
  - Protected by Clerk and `ADMIN_USER_IDS` server-side authorization.
  - Create and edit events, manage publication status (`draft` / `published`), upload toggles, deadlines, and cover photographs.
  - Filter photographs (`approved`, `suspended`, `failed`), inspect reported photos, and bulk suspend, restore, or permanently delete photographs.
  - Direct administrator uploads (up to 100 photos/batch).

## Frontend Structure

- `app/(discovery)` owns `/` and `/events` with the existing public header/footer.
- `app/(event)/events/[slug]` owns the standalone gallery and upload experience with a shared dynamic `EventExperience` layout.
- `components/event-experience` contains the reusable event shell and slug-based theme registry. Themes currently fall back to the unchanged public tokens.
- `PublicSurface` scopes public fonts and design tokens without adding site chrome. Admin routes retain their independent `AdminAuthGate` shell.
- Route groups do not change URLs. See `DESIGN_SYSTEM.md` for the frontend architecture contract and `prd` for product requirements.

## Local Setup

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Copy `.env.example` to `.env` (or `.env.local`) and fill in your Clerk, Neon PostgreSQL, and Cloudflare R2 credentials.
3. Apply the database schema to Neon PostgreSQL:
   ```bash
   pnpm db:migrate
   ```
4. Start the development server:
   ```bash
   pnpm dev
   ```
5. Verify service connections at `http://localhost:3000/api/health`.

## Scripts

- `pnpm dev` — Start development server
- `pnpm build` — Build for production
- `pnpm start` — Start production server
- `pnpm lint` — Run ESLint
- `pnpm db:migrate` — Apply `db/schema.sql` to `DATABASE_URL`
