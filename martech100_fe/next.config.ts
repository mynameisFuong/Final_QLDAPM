import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep production builds from consuming the database's disk reserve on Altare.
  webpack(config, { dev }) {
    if (!dev && process.env.ALTARE_BUILD === "1") config.cache = false;
    return config;
  },
  // Unified server.js hosts Next.js directly; keep standalone opt-in via env.
  ...(process.env.NEXT_OUTPUT_STANDALONE === "true" ? { output: "standalone" as const } : {}),
  // The floating dev badge can cover the mobile navigation/composer controls.
  // Compile/runtime errors still surface through Next's error overlay.
  devIndicators: false,
  // Cho phép dev client/HMR chạy qua mạng LAN và HTTPS tunnel TikTok OAuth.
  // Next.js chỉ nhận hostname ở đây, không nhận protocol hay path.
  allowedDevOrigins: ["127.0.0.1", "192.168.*.*", "*.ngrok-free.dev"],
  // Các trang TikTok/YouTube/Zalo đã chuyển vào /workspace/<platform>. Giữ
  // redirect cho URL cũ vì bookmark và redirect_uri OAuth đã đăng ký bên ngoài
  // vẫn trỏ về đường dẫn cũ.
  async redirects() {
    return [
      { source: "/tiktok-accounts", destination: "/workspace/tiktok", permanent: false },
      { source: "/workspace/tiktok", destination: "/workspace/tiktok/reports", permanent: false },
      {
        source: "/tiktok-accounts/:openId/videos/:path*",
        destination: "/workspace/tiktok/accounts/:openId/videos/:path*",
        permanent: false,
      },
      { source: "/tiktok-posts", destination: "/workspace/tiktok/posts", permanent: false },
      { source: "/marketing-dashboard", destination: "/workspace/tiktok/reports", permanent: false },
      { source: "/youtube", destination: "/workspace/youtube", permanent: false },
      { source: "/youtube/:path*", destination: "/workspace/youtube/:path*", permanent: false },
      { source: "/inbox/zalo", destination: "/workspace/zalo", permanent: false },
      { source: "/integrations", destination: "/workspace/zalo/integrations", permanent: false },
      // Trang tích hợp chỉ chứa thẻ Zalo, nên nó thuộc workspace Zalo chứ không
      // phải Facebook — route cũ bên Facebook chỉ còn là redirect.
      {
        source: "/workspace/facebook/integrations",
        destination: "/workspace/zalo/integrations",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
