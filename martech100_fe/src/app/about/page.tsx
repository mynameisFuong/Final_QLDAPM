import type { Metadata } from "next";
import { AboutContent } from "./about-content";

export const metadata: Metadata = {
  title: "Giới thiệu | Martech100 Social Hub",
  description: "Nền tảng quản lý tập trung các kênh mạng xã hội dành cho tổ chức.",
};

export default function AboutPage() {
  return <AboutContent />;
}
