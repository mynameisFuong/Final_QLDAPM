#!/usr/bin/env python3
"""Read public TikTok comments and return one JSON document on stdout."""

import asyncio
import json
import os
import sys
from datetime import datetime, timezone
from typing import Any
from urllib.parse import unquote, urlsplit

import httpx
from playwright.async_api import Page, async_playwright


def fail(message: str) -> None:
    print(message, file=sys.stderr)
    raise SystemExit(1)


def integer(value: Any, default: int = 0) -> int:
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return default


def timestamp(value: Any) -> str | None:
    seconds = integer(value, -1)
    if seconds < 0:
        return None
    try:
        return datetime.fromtimestamp(seconds, tz=timezone.utc).isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def image_url(data: dict[str, Any]) -> str | None:
    for image in data.get("image_list") or []:
        urls = image.get("url_list") if isinstance(image, dict) else None
        if isinstance(urls, list) and urls and isinstance(urls[0], str):
            return urls[0]
    return None


def proxy_settings(raw: str) -> dict[str, str]:
    parsed = urlsplit(raw)
    if not parsed.scheme or not parsed.hostname or not parsed.port:
        raise ValueError(
            "TIKTOK_PUBLIC_COMMENTS_PROXY phải có dạng "
            "http://user:password@host:port hoặc http://host:port."
        )
    host = f"[{parsed.hostname}]" if ":" in parsed.hostname else parsed.hostname
    result = {"server": f"{parsed.scheme}://{host}:{parsed.port}"}
    if parsed.username:
        result["username"] = unquote(parsed.username)
    if parsed.password:
        result["password"] = unquote(parsed.password)
    return result


def normalize(
    data: dict[str, Any], parent_comment_id: str | None = None
) -> dict[str, Any] | None:
    comment_id = str(data.get("cid") or "").strip()
    text = str(data.get("text") or "").strip()
    attached_image = image_url(data)
    if not comment_id or (not text and not attached_image):
        return None
    user = data.get("user") if isinstance(data.get("user"), dict) else {}
    return {
        "commentId": comment_id,
        "parentCommentId": parent_comment_id,
        "text": text,
        "imageUrl": attached_image,
        "username": user.get("unique_id") or user.get("uniqueId"),
        "displayName": user.get("nickname"),
        "createdAt": timestamp(data.get("create_time")),
        "likes": integer(data.get("digg_count")),
        "replies": integer(
            data.get("reply_comment_count", data.get("reply_comment_total"))
        ),
        "status": "PUBLIC",
    }


async def browser_fetch_json(
    page: Page, path: str, params: dict[str, str | int]
) -> dict[str, Any]:
    payload = await page.evaluate(
        """
        async ({ path, params }) => {
          const query = new URLSearchParams();
          for (const [key, value] of Object.entries(params)) {
            query.set(key, String(value));
          }
          const response = await fetch(`${path}?${query.toString()}`, {
            credentials: 'include',
            headers: { accept: 'application/json, text/plain, */*' },
          });
          if (!response.ok) {
            throw new Error(`TikTok HTTP ${response.status}`);
          }
          return await response.json();
        }
        """,
        {"path": path, "params": params},
    )
    if not isinstance(payload, dict):
        raise RuntimeError("TikTok comment endpoint trả dữ liệu không hợp lệ.")
    if payload.get("status_code") != 0:
        raise RuntimeError(
            f"TikTok comment endpoint trả mã {payload.get('status_code')}."
        )
    return payload


async def collect_browser_endpoint(
    video_id: str,
    count: int,
    ms_token: str,
    browser_name: str,
    headless: bool,
    executable_path: str | None,
    proxy: str,
) -> dict[str, Any]:
    comments: list[dict[str, Any]] = []
    seen: set[str] = set()
    cursor = 0
    has_more = True
    missing_replies = False

    async with async_playwright() as playwright:
        browser_type = getattr(playwright, browser_name, None)
        if browser_type is None:
            raise RuntimeError(
                "TIKTOK_PUBLIC_COMMENTS_BROWSER phải là chromium, firefox hoặc webkit."
            )
        launch_options: dict[str, Any] = {"headless": headless}
        if executable_path:
            launch_options["executable_path"] = executable_path
        if proxy:
            launch_options["proxy"] = proxy_settings(proxy)

        browser_instance = await browser_type.launch(**launch_options)
        try:
            context = await browser_instance.new_context(
                locale="vi-VN",
                viewport={"width": 1365, "height": 900},
            )
            if ms_token:
                await context.add_cookies(
                    [
                        {
                            "name": "msToken",
                            "value": ms_token,
                            "domain": ".tiktok.com",
                            "path": "/",
                            "secure": True,
                        }
                    ]
                )
            page = await context.new_page()
            await page.goto(
                f"https://www.tiktok.com/@x/video/{video_id}",
                wait_until="domcontentloaded",
                timeout=45_000,
            )
            await page.wait_for_timeout(1_500)

            while has_more and len(comments) < count:
                page_size = min(50, count - len(comments))
                payload = await browser_fetch_json(
                    page,
                    "/api/comment/list/",
                    {
                        "aid": "1988",
                        "aweme_id": video_id,
                        "count": page_size,
                        "cursor": cursor,
                    },
                )
                rows = payload.get("comments") or []
                if not isinstance(rows, list):
                    raise RuntimeError(
                        "TikTok comment endpoint trả dữ liệu không hợp lệ."
                    )

                for row in rows:
                    if not isinstance(row, dict) or len(comments) >= count:
                        continue
                    root_id = str(row.get("cid") or "").strip()
                    root = normalize(row)
                    if root and root["commentId"] not in seen:
                        seen.add(root["commentId"])
                        comments.append(root)

                    included_replies = row.get("reply_comment") or []
                    if not isinstance(included_replies, list):
                        included_replies = []
                    for reply in included_replies:
                        if not isinstance(reply, dict) or len(comments) >= count:
                            continue
                        normalized_reply = normalize(reply, root_id or None)
                        if normalized_reply and normalized_reply["commentId"] not in seen:
                            seen.add(normalized_reply["commentId"])
                            comments.append(normalized_reply)

                    expected_replies = integer(
                        row.get("reply_comment_total", row.get("reply_comment_count"))
                    )
                    fetched_for_root = len(included_replies)
                    reply_cursor = 0
                    reply_has_more = expected_replies > fetched_for_root
                    while (
                        root_id
                        and reply_has_more
                        and fetched_for_root < expected_replies
                        and len(comments) < count
                    ):
                        reply_payload = await browser_fetch_json(
                            page,
                            "/api/comment/list/reply/",
                            {
                                "aid": "1988",
                                "comment_id": root_id,
                                "item_id": video_id,
                                "count": min(50, expected_replies - fetched_for_root),
                                "cursor": reply_cursor,
                            },
                        )
                        reply_rows = reply_payload.get("comments") or []
                        if not isinstance(reply_rows, list):
                            break
                        for reply in reply_rows:
                            if not isinstance(reply, dict) or len(comments) >= count:
                                continue
                            normalized_reply = normalize(reply, root_id)
                            if (
                                normalized_reply
                                and normalized_reply["commentId"] not in seen
                            ):
                                seen.add(normalized_reply["commentId"])
                                comments.append(normalized_reply)
                        fetched_for_root += len(reply_rows)
                        next_reply_cursor = integer(
                            reply_payload.get("cursor"), reply_cursor
                        )
                        reply_has_more = (
                            bool(reply_payload.get("has_more"))
                            and bool(reply_rows)
                            and next_reply_cursor != reply_cursor
                        )
                        reply_cursor = next_reply_cursor
                    if fetched_for_root < expected_replies:
                        missing_replies = True

                next_cursor = integer(payload.get("cursor"), cursor)
                has_more = (
                    bool(payload.get("has_more"))
                    and bool(rows)
                    and next_cursor != cursor
                )
                cursor = next_cursor
        finally:
            await browser_instance.close()

    return {
        "videoId": video_id,
        "comments": comments[:count],
        "requested": count,
        "truncated": has_more or missing_replies or len(comments) >= count,
        "transport": "playwright-browser-endpoint",
    }


async def collect_public_endpoint(
    video_id: str, count: int, ms_token: str, proxy: str
) -> dict[str, Any]:
    if not ms_token:
        raise RuntimeError("TikTok public endpoint cần TIKTOK_MS_TOKEN.")

    headers = {
        "accept": "application/json, text/plain, */*",
        "cookie": f"msToken={ms_token}",
        "referer": f"https://www.tiktok.com/@x/video/{video_id}",
        "user-agent": (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/141.0.0.0 Safari/537.36"
        ),
    }
    comments: list[dict[str, Any]] = []
    seen: set[str] = set()
    cursor = 0
    has_more = True

    async with httpx.AsyncClient(
        headers=headers,
        proxy=proxy or None,
        follow_redirects=True,
        timeout=30,
    ) as client:
        while has_more and len(comments) < count:
            page_size = min(50, count - len(comments))
            response = await client.get(
                "https://www.tiktok.com/api/comment/list/",
                params={
                    "aid": "1988",
                    "aweme_id": video_id,
                    "count": page_size,
                    "cursor": cursor,
                    "msToken": ms_token,
                },
            )
            response.raise_for_status()
            payload = response.json()
            if payload.get("status_code") != 0:
                raise RuntimeError(
                    f"TikTok comment endpoint trả mã {payload.get('status_code')}."
                )

            rows = payload.get("comments") or []
            if not isinstance(rows, list):
                raise RuntimeError("TikTok comment endpoint trả dữ liệu không hợp lệ.")
            for row in rows:
                if not isinstance(row, dict):
                    continue
                root = normalize(row)
                if root and root["commentId"] not in seen:
                    seen.add(root["commentId"])
                    comments.append(root)
                root_id = str(row.get("cid") or "").strip()
                for reply in row.get("reply_comment") or []:
                    if not isinstance(reply, dict):
                        continue
                    normalized_reply = normalize(reply, root_id or None)
                    if (
                        normalized_reply
                        and normalized_reply["commentId"] not in seen
                        and len(comments) < count
                    ):
                        seen.add(normalized_reply["commentId"])
                        comments.append(normalized_reply)

            next_cursor = integer(payload.get("cursor"), cursor)
            has_more = bool(payload.get("has_more")) and bool(rows)
            if next_cursor == cursor:
                has_more = False
            cursor = next_cursor

    return {
        "videoId": video_id,
        "comments": comments[:count],
        "requested": count,
        "truncated": has_more or len(comments) >= count,
        "transport": "tiktok-public-endpoint",
    }


async def collect(video_id: str, count: int) -> dict[str, Any]:
    ms_token = os.getenv("TIKTOK_MS_TOKEN", "").strip()
    browser = os.getenv("TIKTOK_PUBLIC_COMMENTS_BROWSER", "chromium").strip() or "chromium"
    headless = os.getenv("TIKTOK_PUBLIC_COMMENTS_HEADLESS", "true").lower() != "false"
    executable_path = os.getenv("TIKTOK_PUBLIC_COMMENTS_BROWSER_PATH", "").strip() or None
    proxy = os.getenv("TIKTOK_PUBLIC_COMMENTS_PROXY", "").strip()
    session_options: dict[str, Any] = {
        "num_sessions": 1,
        "sleep_after": 3,
        "browser": browser,
        "headless": headless,
        "timeout": 30_000,
    }
    if ms_token:
        session_options["ms_tokens"] = [ms_token]
    if executable_path:
        session_options["executable_path"] = executable_path
    if proxy:
        session_options["proxies"] = [proxy_settings(proxy)]

    comments: list[dict[str, Any]] = []
    # Only the optional fallback needs TikTokApi.
    from TikTokApi import TikTokApi

    async with TikTokApi() as api:
        await api.create_sessions(**session_options)
        async for comment in api.video(id=video_id).comments(count=count):
            normalized = normalize(comment.as_dict)
            if normalized is not None:
                comments.append(normalized)

    return {
        "videoId": video_id,
        "comments": comments,
        "requested": count,
        "truncated": len(comments) >= count,
        "transport": "davidteather/TikTok-Api",
    }


async def main() -> None:
    try:
        payload = json.load(sys.stdin)
        video_id = str(payload.get("videoId") or "").strip()
        count = int(payload.get("count") or 100)
    except (json.JSONDecodeError, TypeError, ValueError) as error:
        fail(f"Dữ liệu đầu vào của TikTok comment worker không hợp lệ: {error}")
    if not video_id.isdigit() or len(video_id) > 128:
        fail("TikTok video ID không hợp lệ.")
    if count < 1 or count > 500:
        fail("Số bình luận mỗi lượt phải từ 1 đến 500.")
    ms_token = os.getenv("TIKTOK_MS_TOKEN", "").strip()
    proxy = os.getenv("TIKTOK_PUBLIC_COMMENTS_PROXY", "").strip()
    browser_name = (
        os.getenv("TIKTOK_PUBLIC_COMMENTS_BROWSER", "chromium").strip() or "chromium"
    )
    headless = os.getenv("TIKTOK_PUBLIC_COMMENTS_HEADLESS", "true").lower() != "false"
    executable_path = (
        os.getenv("TIKTOK_PUBLIC_COMMENTS_BROWSER_PATH", "").strip() or None
    )
    browser_error: Exception | None = None
    try:
        result = await collect_browser_endpoint(
            video_id,
            count,
            ms_token,
            browser_name,
            headless,
            executable_path,
            proxy,
        )
    except Exception as error:
        browser_error = error
    else:
        json.dump(result, sys.stdout, ensure_ascii=False)
        return

    endpoint_error: Exception | None = None
    if ms_token:
        try:
            result = await collect_public_endpoint(
                video_id,
                count,
                ms_token,
                proxy,
            )
        except Exception as error:
            endpoint_error = error
        else:
            json.dump(result, sys.stdout, ensure_ascii=False)
            return

    try:
        result = await collect(video_id, count)
    except Exception as library_error:
        print(
            "TikTok comment transports failed: "
            f"browser={type(browser_error).__name__}: {browser_error}; "
            f"endpoint={type(endpoint_error).__name__}: {endpoint_error}; "
            f"fallback={type(library_error).__name__}: {library_error}",
            file=sys.stderr,
        )
        fail(
            "TikTok đang giới hạn truy cập bình luận công khai. "
            "Vui lòng thử đồng bộ lại sau."
        )
    json.dump(result, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    asyncio.run(main())
