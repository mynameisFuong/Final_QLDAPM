import { SocialConnections } from "./social-connections";
import type { ConnectionQuery } from "./connection-route";

export default async function SocialConnectionsPage({ searchParams }: {
  searchParams: Promise<ConnectionQuery>;
}) {
  const { platform, manage } = await searchParams;
  return (
    <SocialConnections
      platform={typeof platform === "string" ? platform : undefined}
      manage={typeof manage === "string" ? manage : undefined}
    />
  );
}
