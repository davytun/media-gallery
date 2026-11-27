import { Suspense } from "react";
import { connection } from "next/server";
import { PublicFooter, PublicHeader } from "@/components/public-shell";
import { PublicEmptyState, PublicLoading, PublicSite } from "@/components/public-ui";
import { EventAlbum } from "@/components/event-album";
import { listPublishedEvents } from "@/services/events";
import styles from "@/components/public-ui.module.css";

async function EventsListContent() {
  await connection();
  const events = await listPublishedEvents();
  return (
    <main id="main-content" className={styles.main}>
      <header className={styles.intro}>
        <p className={styles.eyebrow}>Life at BNJCC</p>
        <h1 className={styles.title}>The galleries.</h1>
        <p className={styles.lede}>Celebrations, fellowship and the moments in between.</p>
      </header>
      {events.length === 0 ? (
        <PublicEmptyState title="A new chapter is coming">
          <p>Check back soon for photographs from our next gathering.</p>
        </PublicEmptyState>
      ) : (
        <div className={styles.bento}>
          {events.map((event) => <EventAlbum key={event.id} event={event} />)}
        </div>
      )}
    </main>
  );
}

export default function EventsPage() {
  return (
    <PublicSite>
      <PublicHeader />
      <Suspense fallback={<PublicLoading />}><EventsListContent /></Suspense>
      <PublicFooter />
    </PublicSite>
  );
}
