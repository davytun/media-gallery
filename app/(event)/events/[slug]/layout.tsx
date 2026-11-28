import { Suspense } from "react";
import { EventExperience } from "@/components/event-experience/event-experience";
import {
  defaultEventTheme,
  getEventTheme,
} from "@/components/event-experience/themes";
import { PublicLoading } from "@/components/public-ui";

async function ThemedEventLayout({
  children,
  params,
}: LayoutProps<"/events/[slug]">) {
  const { slug } = await params;

  return (
    <EventExperience theme={getEventTheme(slug)}>{children}</EventExperience>
  );
}

export default function EventLayout(props: LayoutProps<"/events/[slug]">) {
  return (
    <Suspense
      fallback={
        <EventExperience theme={defaultEventTheme}>
          <PublicLoading label="Loading event experience" />
        </EventExperience>
      }
    >
      <ThemedEventLayout {...props} />
    </Suspense>
  );
}
