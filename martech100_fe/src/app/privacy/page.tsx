import type { Metadata } from "next";
import { PrivacyContent } from "./privacy-content";

export const metadata: Metadata = { title: "Chính sách quyền riêng tư | Martech100 Social Hub" };

export default function PrivacyPage() {
  return <PrivacyContent />;
}
