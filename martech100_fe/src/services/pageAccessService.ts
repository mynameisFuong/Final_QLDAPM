"use client";

import { apiFetch } from "@/lib/api-client";

export type PageAccessStatus = "PENDING" | "APPROVED" | "REJECTED";

export type PagePermissions = {
  canView: boolean;
  canCreatePost: boolean;
  canReplyComment: boolean;
  canReplyMessage: boolean;
  canViewAnalytics: boolean;
};

export type AvailablePage = {
  internalPageId: string;
  facebookPageId: string;
  name: string;
  category: string | null;
  pictureUrl: string | null;
  accessRequestStatus: PageAccessStatus | null;
  permissionStatus: "APPROVED" | "NOT_APPROVED";
  credentialStatus: "AVAILABLE" | "UNAVAILABLE";
};

export type MyPageAccessRequest = {
  requestId: string;
  status: PageAccessStatus;
  requestedAt: string;
  reviewedAt: string | null;
  page: {
    id: string;
    facebookPageId: string;
    name: string;
    category: string | null;
    pictureUrl: string | null;
  };
};

export type PageAccessRequestItem = MyPageAccessRequest & {
  user: { id: string; username: string; email: string } | null;
  reviewer: { id: string; username: string } | null;
};

export type PageAccessRequestList = {
  items: PageAccessRequestItem[];
  total: number;
  page: number;
  limit: number;
};

export function getAvailablePages() {
  return apiFetch<AvailablePage[]>("facebook/available-pages");
}

export function requestPageAccess(pageIds: string[]) {
  return apiFetch<{
    created: { requestId: string; pageId: string; status: PageAccessStatus; requestedAt: string }[];
    skipped: { pageId: string; reason: "ALREADY_APPROVED" | "ALREADY_PENDING" }[];
  }>("facebook/page-access/request", {
    method: "POST",
    body: JSON.stringify({ pageIds }),
  });
}

export function getMyPageAccessRequests() {
  return apiFetch<MyPageAccessRequest[]>("facebook/page-access/my-requests");
}

export function listPageAccessRequests(status?: PageAccessStatus) {
  const query = status ? `?status=${status}` : "";
  return apiFetch<PageAccessRequestList>(`admin/page-access/requests${query}`);
}

export function approvePageAccessRequest(
  requestId: string,
  permissions?: Partial<PagePermissions>,
) {
  return apiFetch<{ requestId: string; status: PageAccessStatus }>(
    `admin/page-access/${encodeURIComponent(requestId)}/approve`,
    {
      method: "POST",
      body: JSON.stringify(permissions ?? {}),
    },
  );
}

export function rejectPageAccessRequest(requestId: string) {
  return apiFetch<{ requestId: string; status: PageAccessStatus }>(
    `admin/page-access/${encodeURIComponent(requestId)}/reject`,
    { method: "POST" },
  );
}

export function updatePageAccessPermissions(
  requestId: string,
  permissions: Partial<PagePermissions>,
) {
  return apiFetch<{ requestId: string }>(
    `admin/page-access/${encodeURIComponent(requestId)}/permissions`,
    {
      method: "PATCH",
      body: JSON.stringify(permissions),
    },
  );
}
