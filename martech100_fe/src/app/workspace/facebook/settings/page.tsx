import { FacebookSettingsClient } from "./facebook-settings-client";

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function FacebookWorkspaceSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;

  return (
    <FacebookSettingsClient
      callbackConnected={firstValue(query.connected) === "true"}
      callbackError={firstValue(query.error)}
    />
  );
}
