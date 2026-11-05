import type { PlatformId } from "../platforms.config";

// Translucent pearl glass: white highlights, subtle brand tint and a defined edge.
export const DAYLIGHT_PLATFORM_COLORS: Record<PlatformId, {
  accent: string;
  surface: string;
  border: string;
  iconSurface: string;
}> = {
  facebook: { accent: "#2765B5", surface: "linear-gradient(160deg, rgba(255,255,255,.94) 0%, rgba(241,247,255,.87) 42%, rgba(215,229,246,.78) 100%)", border: "#A9BED8", iconSurface: "linear-gradient(145deg, #FFFFFF 0%, #F4F8FF 45%, #C9DCF1 100%)" },
  zalo: { accent: "#226B9C", surface: "linear-gradient(160deg, rgba(255,255,255,.94) 0%, rgba(240,248,252,.87) 42%, rgba(216,233,243,.78) 100%)", border: "#A5C1D3", iconSurface: "linear-gradient(145deg, #FFFFFF 0%, #F3FAFD 45%, #CCE2EF 100%)" },
  tiktok: { accent: "#147989", surface: "linear-gradient(160deg, rgba(255,255,255,.94) 0%, rgba(242,249,249,.87) 42%, rgba(221,236,237,.78) 100%)", border: "#A7C8CC", iconSurface: "linear-gradient(145deg, #FFFFFF 0%, #F4FBFA 45%, #CFE6E5 100%)" },
  youtube: { accent: "#B73850", surface: "linear-gradient(160deg, rgba(255,255,255,.94) 0%, rgba(253,244,247,.87) 42%, rgba(243,220,231,.78) 100%)", border: "#D6ACBD", iconSurface: "linear-gradient(145deg, #FFFFFF 0%, #FFF5F7 45%, #EFD2DF 100%)" },
  web: { accent: "#6C54A3", surface: "linear-gradient(160deg, rgba(255,255,255,.94) 0%, rgba(248,244,253,.87) 42%, rgba(231,223,246,.78) 100%)", border: "#BEB0D7", iconSurface: "linear-gradient(145deg, #FFFFFF 0%, #FAF6FF 45%, #DDD1EF 100%)" },
};
