import type { Metadata } from "next";
import { TermsContent } from "./terms-content";

export const metadata: Metadata = { title: "Điều khoản sử dụng | Martech100 Social Hub" };

export default function TermsPage() {
  return <TermsContent />;
}
