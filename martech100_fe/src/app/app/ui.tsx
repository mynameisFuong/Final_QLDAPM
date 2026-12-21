"use client";

export { Card, ErrorNote, PrimaryButton, SecondaryButton, SuccessNote } from "@/app/settings/ui";

/**
 * Which events an app receives: its owner's only, or every member's once it is
 * shared with an organization.
 */
export function ScopeBadge({ organization }: { organization: { name: string } | null }) {
  return organization ? (
    <span className="inline-flex shrink-0 items-center rounded-full border border-app-primary/25 bg-app-primary-soft px-2.5 py-0.5 text-[11.5px] font-semibold text-app-primary-ink">
      Tổ chức · {organization.name}
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center rounded-full border border-app-border bg-app-muted px-2.5 py-0.5 text-[11.5px] font-semibold text-app-ink-muted">
      Cá nhân
    </span>
  );
}
