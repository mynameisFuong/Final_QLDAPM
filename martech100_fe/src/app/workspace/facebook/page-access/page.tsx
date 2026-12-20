import { redirectToConnections, type ConnectionQuery } from "@/app/platforms/connections/connection-route";

export default async function LegacyFacebookPageAccess({ searchParams }: {
  searchParams: Promise<ConnectionQuery>;
}) {
  redirectToConnections("facebook", { ...await searchParams, access: "1" });
}
