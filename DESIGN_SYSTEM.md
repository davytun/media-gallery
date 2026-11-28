# BNJCC Public Frontend Architecture and Design System

Design and frontend architecture authority. Visual authority: the supplied official 2026 Annual Adult Harvest flyer and the owner's confirmed premium, photography-led, mobile-first direction. Strategic context: `PRODUCT.md`. Product behavior: `prd` and `README.md`.

## 1. Intent and implementation plan

The website preserves the church's celebrations and demonstrates the owner's design and software craftsmanship. Approximately 99% of visitors are expected on phones. Begin with a person opening a shared album on a phone in daylight: photographs should arrive quickly, labels should be readable and actions should be easy to reach.

Phase 01 sequence:

1. Establish public-only brand tokens and load the two requested font families.
2. Build a reusable public shell, album, empty state and loading pattern.
3. Apply the foundation to the homepage, event index, gallery and upload page.
4. Prepare natural-ratio masonry photographs and editorial bento album layouts.
5. Review narrow phones, larger phones and desktop; refine alignment, text wrapping and interaction states.
6. Run existing lint and build checks, inspect the diff and report limits.

Future phases can refine event-specific art direction and curated image selection. They do not require rebuilding the visual foundation. Publishing, infrastructure and changes to the administration dashboard require separate scope and are not part of this phase.

### Standalone event architecture revision

The primary public journey now starts at a shared `/events/[slug]` link. Each event is an independent photography experience rather than a page inside a conventional church website.

- `app/(event)/events/[slug]/layout.tsx` owns the gallery and upload shell. It never renders `PublicHeader`, `PublicFooter` or administrative navigation.
- `app/(discovery)` owns `/` and `/events`. These remain secondary discovery routes with the existing public header and footer.
- `EventExperience` provides the reusable event boundary, skip link and theme hook. `getEventTheme(slug)` currently falls back to the unchanged public tokens for every event; the registry is intentionally empty until new art direction is approved.
- `PublicSurface` shares only public fonts, scoped tokens and base presentation. It does not imply shared site chrome.
- The root layout and `AdminAuthGate` remain separate from both public layouts. No database, API, infrastructure or deployment behavior changes.

This revision is structural only. Existing visual styling, event content, gallery behavior and administrative UI are not redesigned.

## 2. Research and references

Reviewed 27 November 2026:

- [Pixieset Client Gallery](https://pixieset.com/client-gallery/): album covers, photography-led layouts and individual photo delivery. Apply the album-first hierarchy and minimal surrounding UI.
- [Pic-Time](https://www.pic-time.com/): cover composition, editorial gallery presentation and mobile experience. Apply intentional cover proportions and generous image space.
- [Pixieset mobile download guidance](https://help.pixieset.com/hc/en-us/articles/115003733511-Downloading-photos-to-mobile-devices): individual downloads are accessed from a photo view. Keep a visible download action both on gallery tiles and in the preview; do not add registration or ZIP workflows.
- [Cormorant Garamond specimen](https://fonts.google.com/specimen/Cormorant+Garamond) and [Manrope specimen](https://fonts.google.com/specimen/Manrope): retain the exact families specified by the owner. Premium typography comes from their sizing, weight, measure and use.

These are references for principles, not templates to copy. The owner's Hamtavu reference could not be identified reliably by name; a link is pending. No claim of having reviewed it is made.

Do not generate event photographs, church buildings, mascots or raster UI mockups. Use authentic approved event photography. The supplied flyer is a visual reference, not a replacement for the website layout or an image asset currently stored in this repository.

## 3. Visual direction

White is the main canvas. Royal purple is the dominant brand colour through headings, navigation, focus and actions. Gold appears as fine rules and small borders, borrowing the flyer's harvest details. Soft lavender separates quiet support areas. Images provide most of the visual richness.

Avoid full-page purple, simulated metallic lettering, gradient text, glass panels, decorative blobs, scroll-jacking, automatic carousels and repetitive icon cards. Do not reproduce the flyer's dense poster hierarchy in the website. Do not add lengthy marketing sections or invented statistics.

## 4. Colour system

Brand primitives are exact hex values requested by the owner. Do not replace them with approximate OKLCH conversions.

| Token / role | Value | Use |
| --- | --- | --- |
| `--brand-purple` / primary | `#330065` | Headings, primary controls, navigation and key links |
| `--brand-secondary` / ring | `#821AB7` | Focus indicator and secondary brand emphasis |
| `--brand-gold` | `#D4AF37` | Decorative rules and fine borders only |
| `--brand-bronze` | `#B15B12` | Reserved for event-specific decorative detail |
| `--brand-red` / destructive | `#990100` | Errors and destructive meaning, never routine CTAs |
| secondary / accent surface | `#FFF8FF` | Footer, quiet panels and empty state surfaces |
| background / card | `#FFFFFF` | Main canvas and image action backgrounds |
| foreground | `#242424` | Body copy |
| muted foreground | `#6B6170` | Dates, counts, supporting copy |
| muted surface | `#F6F1F8` | Loading and media backing |
| border | `#E7DFEA` | Nonessential separators |
| input | `#998A9F` | Input boundaries |

Text must meet WCAG AA: 4.5:1 for normal text and 3:1 for large text. Gold on white does not meet normal text contrast. Never use gold for small labels or essential controls. Status information always includes words or icons, not colour alone. Decorative light borders must not carry essential control identification.

Harvest 2026 scopes a warmer gold palette on `.harvestMain`: `--brand-gold: #E6B83F`, `--brand-gold-light: #FFD12B`, `--brand-gold-soft: #D9C18A`, and `--brand-gold-deep: #8A6318`. The light tone is reserved for the large calligraphy title on purple; the deep tone supports short notices on off-white. The base brand tokens remain unchanged for discovery pages.

Public pages deliberately use a light theme. The photo lightbox uses `#170F1D` to let images remain the focus, with white controls. This does not introduce a site-wide dark theme.

## 5. Typography

The public base uses two families, with one event-specific script:

- **Cormorant Garamond:** headings and the footer's short signature line. Weights 500 and 600, with 600 the heading default. Use upright forms; avoid decorative italics in every heading.
- **Manrope:** body copy, navigation, buttons, dates, counts, forms and captions. Use 400 for reading, 500 for supporting UI and 600–700 for emphasis. The compact BNJCC wordmark uses 800.
- **Bellissima:** the approved Harvest 2026 gallery title only, at weight 400 with a script fallback.

Load the base families via `next/font/google` and Bellissima via `next/font/local` from `public/font/Bellissima.ttf`. Use CSS variables and `display: swap`; Next.js self-hosts the resulting font assets. Georgia, Arial and system script fonts remain fallbacks. Do not apply these families to the administration dashboard or sign-in page.

| Style | Size | Weight / line height |
| --- | --- | --- |
| Display / page title | `clamp(2.75rem, 6vw, 5.5rem)` | Cormorant 600 / 1.08 |
| Event title | `clamp(2.5rem, 5vw, 4.5rem)` | Cormorant 600 / 1.08 |
| Section heading | `clamp(2rem, 3vw, 2.75rem)` | Cormorant 600 / 1.08 |
| Album title | `clamp(1.75rem, 3vw, 2.5rem)` | Cormorant 600 / 1.08 |
| Body | 1rem | Manrope 400 / 1.65–1.75 |
| Button / text action | 0.875rem | Manrope 600 / 1.4 |
| Metadata | 0.75rem | Manrope 400 / 1.65 |
| Eyebrow | 0.6875rem | Manrope 700 / 1.5, tracking 0.13em |

Main copy remains 16px at the default browser setting. Small type is limited to short nonessential labels. Inputs use at least 1rem to avoid small mobile form text. Keep body lines below 65–75 characters; introductions are closer to 42 characters. Balance headings and wrap long event names without clipping.

Underlining is a link treatment, not a font family. Use a fine underline with a 0.35em offset for text actions. Do not underline static headings, paragraphs or button labels. Do not use uppercase paragraphs; reserve capitals for short eyebrows.

## 6. Spacing, shape and elevation

Use a 4px base with an 8px rhythm for primary layout: 4, 8, 12, 16, 24, 32, 48, 64, 96px. The 4px and 12px steps handle small optical adjustments.

| Token | Value |
| --- | --- |
| `--space-xs` | 0.25rem |
| `--space-sm` | 0.5rem |
| `--space-md` | 1rem |
| `--space-lg` | 1.5rem |
| `--space-xl` | 2rem |
| `--space-section` | `clamp(3rem, 6vw, 5.5rem)` |
| `--page-gutter` | `clamp(1.25rem, 4vw, 3rem)` |

Maximum page width: 82rem, including gutters. Upload reading width: 58rem. Use 8px corners on controls and photo tiles, 12px on album images and larger surfaces. Circular controls are reserved for image download/open affordances. Avoid excessive pills and nested card containers.

Album captions sit directly on the page. Images, spacing and typography establish grouping; do not add a shadowed box around every album. Prefer a fine border to heavy elevation. Layering remains simple: base content, preview at z-50, skip link at z-100.

## 7. Components and interactions

### Discovery shell

`PublicSite` supplies fonts, public-only theme tokens and a keyboard-visible skip link for `/` and `/events`. `PublicHeader` contains a compact BNJCC identity and direct Galleries/Admin links. The camera symbol identifies the media gallery; it is not a reconstruction of the official church seal. Keep the full church name and address in the footer.

The header is in normal flow so it does not consume photo browsing space on phones. There are too few navigation items to justify a hamburger menu. Maintain 44px targets and avoid horizontal overflow at 320px.

### Standalone event shell

`EventExperience` supplies the same scoped public visual foundation and skip link for `/events/[slug]` and `/events/[slug]/upload`, but no shared header, navigation, footer or Admin link. The gallery exposes only event-scoped sharing and upload controls; upload returns to its event gallery. The general directory is not a required step or a default back-link from an event.

The dynamic event layout resolves a theme by slug and applies `data-event-theme` plus optional CSS-variable overrides at the event boundary. All events currently inherit the existing tokens unchanged. Future theme entries can adjust approved event art direction without introducing event database fields or affecting discovery and admin pages.

### Buttons and links

Continue using `Button` and `buttonVariants` from the existing shared component. Public-only CSS raises their minimum height and width to 44px, uses 8px corners and consistent padding. The admin component implementation stays unchanged.

| Variant | Purpose |
| --- | --- |
| Default | Royal purple fill with white text, primary action |
| Outline | Quiet secondary action such as Share or contribute |
| Secondary / ghost | Low-emphasis actions using soft public tokens |
| Destructive | Existing error/destructive behavior with deep red |
| Text link | Underline plus an optional small directional icon |

Use a visible 2px purple focus outline with a 4px offset. Pressed actions shift at most 1px. Disabled controls have reduced opacity and retain native disabled semantics. Show progress text/spinner while loading and explicit retry actions after failure. Do not rely on hover to expose controls.

### Album card

`EventAlbum` is one semantic link with an image, date, photo count, title and a concise View gallery affordance. Optional accepting-photos status includes a text label. Featured descriptions are limited to two lines; titles are not line-clamped.

Use the selected event cover when available. If no cover is selected and the album contains photographs, use the first approved photo through the existing read service. This adds a read only for albums missing covers; it does not write event data. Truly empty albums show an honest coming-soon treatment, never fabricated imagery.

### Icons

Use the existing Lucide library. Typical sizes: 14–16px inline, 20px in image actions, 28–32px for empty media. Use consistent stroke weights, usually 1.5–2. Decorative icons have `aria-hidden`; icon-only controls have descriptive accessible names.

### Empty, loading and error states

`PublicEmptyState` combines a quiet soft surface, short heading and useful next step. `PublicLoading` reserves image space, exposes a loading status and respects reduced motion. Existing public errors and retry flows remain intact. Do not present skeletons as real content or animate essential content into visibility.

### Upload and consent

Preserve validation, batch size, retries, processing and publication behavior. Keep the event name and public visibility explanation visible. The existing uploader inherits public colours and button sizing only inside `PublicSurface`, through either `PublicSite` or `EventExperience`; the same uploader in admin retains its original styles. The public file selection area also supports Enter and Space; admin mode keeps its existing markup semantics. Consent uses readable 1rem text. Consent and reporting are functional content, not decoration to remove for visual simplicity.

## 8. Photography and layout patterns

### Standalone event gallery and upload

A shared event link opens directly on the event cover, identity, sharing and upload controls, followed by the photograph grid. No discovery header, footer, directory back-link or Admin link interrupts this journey. The upload page keeps the same event boundary and offers only a return to the current event. Event themes can be layered at this boundary without changing gallery or uploader behavior.

### Phone-first discovery homepage

Compact header → short introduction → featured album → available supporting albums → footer. This homepage and the event directory are secondary discovery surfaces, not prerequisites for an event visit. No full-screen promotional hero, long feature sections or invented social proof. The featured image follows the introduction without a large empty viewport. Desktop adds a split image/caption composition.

### Editorial bento event index

- Below 640px: one album per row, full readable caption and 4:3 images.
- From 640px: two columns, with the lead album spanning both and using 16:9.
- From 1024px: three columns, with the lead spanning two and a taller second cover.
- Preserve DOM order. Do not use dense placement to visually reorder links.
- With one or two events, keep natural whitespace; do not invent albums to fill a grid.

### Pinterest-style masonry

The gallery uses CSS columns and `break-inside: avoid`: two columns on phones, three from 640px and four from 1024px. Gaps progress from 8px to 12px to 16px. Images preserve natural aspect ratio and use available width/height metadata to reserve space. Do not crop every photograph into a square.

CSS column reading order runs down each column, then across. Keyboard and lightbox navigation follow the same source order. Additional pages can rebalance the columns and move existing tiles. If strict row ordering or stable append positions become a product requirement, replace this presentation with a measured row-based masonry layout rather than changing data order.

Use existing thumbnails for browsing, previews for the lightbox and existing download endpoints for high-quality files. Lazy-load gallery images. Do not pull full-quality download files into thumbnail grids. The lead cover may load eagerly; supporting albums load lazily.

### Preview

Keep previous/next, swipe, Escape, report, close and download behavior. Use 44px minimum controls, a dark neutral viewing surface and safe-area padding. Move focus into the preview when it opens, contain Tab navigation and restore focus on close. Fit the photograph within the available viewport; do not give it a fixed desktop-height crop on a phone.

## 9. Motion

Default transitions: 180ms for controls and up to 500ms for subtle image scale. Ease with `cubic-bezier(0.22, 1, 0.36, 1)`. Hover scale is 1.02–1.025 and only enabled for hover-capable devices. Do not animate page layout or block entry behind a reveal sequence. Reduced motion removes transitions, movement and skeleton animation throughout the public shell.

## 10. Frontend architecture, code map and usage

### Route and layout boundaries

| Route | Source | Layout boundary | Visitor role |
| --- | --- | --- | --- |
| `/` | `app/(discovery)/page.tsx` | `DiscoveryLayout` | Secondary discovery |
| `/events` | `app/(discovery)/events/page.tsx` | `DiscoveryLayout` | Secondary directory |
| `/events/[slug]` | `app/(event)/events/[slug]/page.tsx` | Dynamic `EventLayout` | Primary standalone event |
| `/events/[slug]/upload` | `app/(event)/events/[slug]/upload/page.tsx` | The same dynamic `EventLayout` | Event-scoped contribution |
| `/admin/**` | `app/admin/**` | Existing `AdminAuthGate` shell | Administration only |

Parenthesized route groups organize source files without changing URLs. The root layout continues to provide only Clerk, document structure and root Geist fonts. Public discovery chrome and public event presentation are sibling concerns; neither wraps admin routes.

### Component map

| File | Responsibility |
| --- | --- |
| `components/public-ui.tsx` | Scoped font loading, `PublicSurface`, `PublicSite`, empty/loading patterns |
| `components/public-ui.module.css` | Public tokens, typography, component and layout rules |
| `components/public-shell.tsx` | Discovery-only public header/footer and unchanged date helper |
| `components/event-experience/event-experience.tsx` | Reusable standalone event shell, skip link and theme boundary |
| `components/event-experience/themes.ts` | Event theme type, default theme and slug registry |
| `components/event-album.tsx` | Reusable event album presentation for discovery pages |
| `components/gallery/event-gallery.tsx` | Natural-ratio masonry presentation, existing gallery flow |
| `components/gallery/photo-lightbox.tsx` | Existing preview with public sizing and surface adjustments |
| `components/upload/photo-uploader.tsx` | Existing public/admin upload behavior |
| `app/(event)/events/[slug]/loading.tsx` | Event route loading state inside the event shell |

### Composition

Discovery pages receive their chrome from `app/(discovery)/layout.tsx`:

```tsx
<PublicSite>
  <PublicHeader />
  <Suspense fallback={<PublicLoading />}>
    {/* Discovery page content */}
  </Suspense>
  <PublicFooter />
</PublicSite>
```

Event pages receive their standalone shell from `app/(event)/events/[slug]/layout.tsx`:

```tsx
const { slug } = await params;

<EventExperience theme={getEventTheme(slug)}>
  {/* Gallery or upload page content; no PublicHeader/PublicFooter */}
</EventExperience>
```

The event layout owns the skip link and theme, so gallery and upload pages must not wrap themselves in `PublicSite` or duplicate the shell. `loading.tsx` supplies the route-level fallback inside that layout.

### Theme contract

`EventTheme` has a stable `id` and optional CSS custom-property overrides. `getEventTheme(slug)` returns a registered theme or `defaultEventTheme`. The registry starts empty, preserving the current appearance for every event. Add a theme only when its art direction is approved, and scope overrides to public tokens rather than global `:root` values. Event theming must not require database columns, API changes or admin UI changes.

Theme variables remain scoped to the CSS module's `.site`, now rendered by `PublicSurface`. Do not move them to `:root` or change shared button defaults as a shortcut. Root Geist fonts, admin pages, authentication, API routes, storage, database schema and deployment settings remain outside this implementation. One local styling configuration fix narrows the existing Tailwind loader in `next.config.ts` from every CSS file to `app/globals.css`: the original wildcard rewrote CSS modules into plain CSS and erased their class exports, including font-generated modules. No hosting or service configuration is changed.

## 11. Acceptance review

- Inspect 320px, 390px and 430px phone layouts, then tablet and wide desktop.
- Open `/events/[slug]` and `/events/[slug]/upload` directly; confirm no shared public header, main navigation, footer, Admin link or directory back-link appears.
- Confirm both event pages use the same `EventExperience` boundary and `data-event-theme` value, with one skip link and one `main-content` target.
- Confirm `/` and `/events` retain the discovery header/footer and all existing URLs remain unchanged.
- Confirm admin pages still use only `AdminAuthGate` and root styling.
- Confirm no horizontal overflow, awkward heading breaks or overlapping actions.
- Check gallery, preview and upload on touch as well as keyboard.
- Verify empty albums, missing covers, long names, loading, errors and closed uploads.
- Confirm images load and retain correct proportions.
- Check hover, focus-visible, active, disabled and reduced-motion states.
- Re-run `pnpm.cmd lint`, `pnpm.cmd exec tsc --noEmit` and `pnpm.cmd build`.
- Verify admin/backend/infrastructure files are absent from the change set; the documented Tailwind loader correction is the only build configuration change.
- Do not claim real-device verification from browser emulation. Record actual checks and limitations in the delivery report.

## 12. Phase 01 verification record

27 November 2026:

- `pnpm.cmd lint`: passed, exit 0.
- `pnpm.cmd build`: passed, including TypeScript compilation and generation of all 20 pages.
- `pnpm.cmd exec tsc --noEmit`: passed during implementation; final source also passed the production build's TypeScript check.
- `git diff --check`: passed.
- Visually inspected the live homepage and event gallery at 390px, the event gallery at 320px, an approximately 800px browser window, and the desktop homepage/upload page at 1280px. Shortened the homepage heading after the first visual pass.
- Verified requested fonts render, image assets load, album navigation works, mobile actions remain visible and the upload selector is exposed as a keyboard-operable button.
- Browser inspection caught the CSS module export problem despite a successful initial build. Narrowing the Tailwind rule restored component styles and font-generated classes; the corrected production build passes.

Limits: current live data contains one event with one test artwork image. Multiple-album bento composition, mixed portrait/landscape content and paginated masonry need a representative content review. No new images were generated or uploaded, and no reports or uploads were submitted during this UI pass. Real iPhone/Android, swipe behavior, full upload/download flows and signed-in admin regression checks have not been exercised. The existing browser profile also produces hydration warnings showing extension-injected attributes (including `cz-shortcut-listen`), alongside Clerk development-key warnings; these were not suppressed or addressed by changing authentication code.

Choose approved church photographs and the intended cover crop before the final event-content review. The test event's stored date is 27 November 2026; the supplied flyer states 6 December 2026 at 11:00 AM. This UI phase deliberately does not edit event records.

## 13. Standalone event architecture verification record

28 November 2026:

- `pnpm.cmd lint`: passed, exit 0.
- `pnpm.cmd build`: passed, including TypeScript compilation and generation of all 20 pages.
- `pnpm.cmd exec tsc --noEmit`: passed.
- `git diff --check`: passed.
- Generated route types and the production route manifest preserve `/`, `/events`, `/events/[slug]` and `/events/[slug]/upload`; route groups do not alter URLs.
- Source audit found no `PublicHeader`, `PublicFooter`, `PublicSite`, Admin link or directory back-link inside `app/(event)`. Public header/footer composition occurs only in `app/(discovery)/layout.tsx`.
- The final event layout resolves params inside Suspense to satisfy Next.js 16 Cache Components while retaining streamed loading.
- No admin, API, service, database, infrastructure or deployment source files changed.

Limits: this was a structural verification pass, not a redesign or live browser/device review. Gallery interaction, lightbox, upload/download/reporting, signed-in administration and moderation still require their existing runtime regression coverage.
