import { redirect } from "next/navigation";

export default function FacebookMessagesRedirectPage() {
  redirect("/workspace/facebook/inbox");
}
