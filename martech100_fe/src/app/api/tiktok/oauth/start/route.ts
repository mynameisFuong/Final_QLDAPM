export function GET() {
  return new Response(null, {
    status: 303,
    headers: { Location: "/platforms/connections?platform=tiktok&manage=tiktok", "Cache-Control": "no-store" },
  });
}
