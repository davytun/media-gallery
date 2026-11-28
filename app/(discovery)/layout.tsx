import { PublicFooter, PublicHeader } from "@/components/public-shell";
import { PublicSite } from "@/components/public-ui";

export default function DiscoveryLayout({ children }: LayoutProps<"/">) {
  return (
    <PublicSite>
      <PublicHeader />
      {children}
      <PublicFooter />
    </PublicSite>
  );
}
