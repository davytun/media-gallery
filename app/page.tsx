import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowUpRight, Upload } from "lucide-react";
import { PublicFooter, PublicHeader } from "@/components/public-shell";
import { PublicEmptyState, PublicLoading, PublicSite } from "@/components/public-ui";
import { EventAlbum } from "@/components/event-album";
import { buttonVariants } from "@/components/ui/button";
import { listPublishedEvents } from "@/services/events";
import styles from "@/components/public-ui.module.css";

async function HomeContent() {
  await connection();
  const events = await listPublishedEvents();
  const [featured, ...otherEvents] = events;

  return (
    <main id="main-content" className={styles.main}>
      <section className={styles.intro}>
        <p className={styles.eyebrow}>The BNJCC photo archive</p>
        <h1 className={styles.title}>Our moments.<br />Our memories.</h1>
        <p className={styles.lede}>Photographs from our church family, yours to keep.</p>
      </section>
      {!featured ? (
        <PublicEmptyState title="Memories are on their way">
          <p>Our event galleries will appear here as soon as they are published.</p>
        </PublicEmptyState>
      ) : (
        <>
          <section aria-labelledby="featured-title">
            <div className={styles.sectionHeading}>
              <h2 id="featured-title">In the spotlight</h2>
              <Link href="/events" className={styles.textLink}>All galleries <ArrowUpRight size={16} aria-hidden="true" /></Link>
            </div>
            <EventAlbum event={featured} featured />
            {featured.uploads_open && (
              <div className={styles.featureActions}>
                <Link href={`/events/${featured.slug}/upload`} className={buttonVariants({ variant: "outline" })}>
                  <Upload size={16} aria-hidden="true" /> Share your photos
                </Link>
              </div>
            )}
          </section>
          {otherEvents.length > 0 && (
            <section className={styles.section} aria-labelledby="albums-title">
              <div className={styles.sectionHeading}><h2 id="albums-title">More moments together</h2></div>
              <div className={styles.bento}>
                {otherEvents.map((event) => <EventAlbum key={event.id} event={event} />)}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}

export default function HomePage() {
  return (
    <PublicSite>
      <PublicHeader />
      <Suspense fallback={<PublicLoading />}><HomeContent /></Suspense>
      <PublicFooter />
    </PublicSite>
  );
}
