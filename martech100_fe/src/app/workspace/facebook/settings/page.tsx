import { redirectToConnections, type ConnectionQuery } from "@/app/platforms/connections/connection-route";

export default async function LegacyConnectionsPage({ searchParams }: {
  searchParams: Promise<ConnectionQuery>;
}) {
  redirectToConnections("facebook", await searchParams);
}
