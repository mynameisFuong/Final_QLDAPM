#!/usr/bin/env python3
"""Read a public TikTok profile and its recent public videos as one JSON document."""

import asyncio
import json
import os
import random
import re
import sys
import time
from typing import Any
from urllib.parse import unquote, urlsplit

import httpx
from playwright.async_api import Response, async_playwright


def fail(message: str) -> None:
    print(message, file=sys.stderr)
    raise SystemExit(1)


def integer(value: Any) -> int | None:
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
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


def first_url(value: Any) -> str | None:
    if isinstance(value, str) and value.startswith("http"):
        return value
    if isinstance(value, dict):
        for key in ("urlList", "url_list"):
            urls = value.get(key)
            if isinstance(urls, list) and urls and isinstance(urls[0], str):
                return urls[0]
    if isinstance(value, list) and value and isinstance(value[0], str):
        return value[0]
    return None


def video_play_url(video: dict[str, Any]) -> str | None:
    """Prefer the same-origin TikTok media URL; CDN variants often reject hotlinks."""
    candidates: list[tuple[int, str]] = []
    bitrate_info = video.get("bitrateInfo") or video.get("bitrate_info") or []
    if isinstance(bitrate_info, list):
        for item in bitrate_info:
            if not isinstance(item, dict):
                continue
            bitrate = integer(item.get("Bitrate") or item.get("bitrate")) or 0
            play_addr = (
                item.get("PlayAddr")
                or item.get("playAddr")
                or item.get("PlayAddrStruct")
                or item.get("playAddrStruct")
            )
            urls: list[str] = []
            if isinstance(play_addr, dict):
                raw_urls = play_addr.get("UrlList") or play_addr.get("urlList") or []
                if isinstance(raw_urls, list):
                    urls = [url for url in raw_urls if isinstance(url, str)]
            elif isinstance(play_addr, str):
                urls = [play_addr]
            candidates.extend((bitrate, url) for url in urls if url.startswith("https://"))

    candidates.sort(key=lambda candidate: candidate[0], reverse=True)
    for _, url in candidates:
        if (urlsplit(url).hostname or "").lower() == "www.tiktok.com":
            return url
    if candidates:
        return candidates[0][1]
    return first_url(
        video.get("playAddr")
        or video.get("playAddrStruct")
        or video.get("downloadAddr")
    )


def normalize_video(
    data: dict[str, Any], username: str, source_type: str
) -> dict[str, Any] | None:
    video_id = str(data.get("id") or "").strip()
    if not video_id:
        return None
    stats = data.get("statsV2") or data.get("stats") or {}
    video = data.get("video") if isinstance(data.get("video"), dict) else {}
    image_post = (
        data.get("imagePost") if isinstance(data.get("imagePost"), dict) else None
    )
    images = image_post.get("images") if image_post else []
    image_urls = [
        url
        for image in images if isinstance(images, list) and isinstance(image, dict)
        if (url := first_url(image.get("imageURL") or image.get("imageUrl")))
    ]
    content_type = "PHOTO" if image_post is not None else "VIDEO"
    music = data.get("music") if isinstance(data.get("music"), dict) else {}
    description = str(data.get("desc") or "").strip()
    return {
        "id": video_id,
        "title": description.splitlines()[0][:500] if description else None,
        "description": description or None,
        "shareUrl": (
            f"https://www.tiktok.com/@{username}/"
            f"{'photo' if content_type == 'PHOTO' else 'video'}/{video_id}"
        ),
        "coverImageUrl": (
            first_url((image_post or {}).get("cover", {}).get("imageURL"))
            or (image_urls[0] if image_urls else None)
            or first_url(video.get("cover"))
            or first_url(video.get("originCover"))
            or first_url(video.get("dynamicCover"))
        ),
        "embedLink": (
            f"https://www.tiktok.com/player/v1/{video_id}"
            if content_type == "VIDEO"
            else None
        ),
        "playUrl": video_play_url(video) if content_type == "VIDEO" else None,
        "musicUrl": first_url(music.get("playUrl") or music.get("play_url")),
        "musicTitle": str(music.get("title") or "").strip() or None,
        "musicAuthor": str(music.get("authorName") or "").strip() or None,
        "contentType": content_type,
        "sourceType": source_type,
        "imageUrls": image_urls,
        "publishedAt": integer(data.get("createTime")),
        "duration": integer(video.get("duration")),
        "height": integer(video.get("height")),
        "width": integer(video.get("width")),
        "isAigc": bool(data.get("aigcLabelType")) if data.get("aigcLabelType") is not None else None,
        "views": integer(stats.get("playCount")),
        "likes": integer(stats.get("diggCount")),
        "comments": integer(stats.get("commentCount")),
        "shares": integer(stats.get("shareCount")),
    }


def profile_from_html(html: str) -> dict[str, Any] | None:
    """Extract public profile data from TikTok's hydrated page payload."""
    match = re.search(
        r'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)</script>',
        html,
        re.DOTALL,
    )
    if not match:
        return None
    try:
        payload = json.loads(match.group(1))
    except json.JSONDecodeError:
        return None
    detail = payload.get("__DEFAULT_SCOPE__", {}).get("webapp.user-detail", {})
    user_info = detail.get("userInfo") or {}
    profile = user_info.get("user") or {}
    if not profile.get("id") or not profile.get("uniqueId"):
        if integer(detail.get("statusCode")) == 10221:
            raise RuntimeError(
                "Không tìm thấy kênh TikTok; tài khoản có thể đã đổi username "
                "hoặc không còn tồn tại."
            )
        return None
    return {
        "userInfo": user_info,
        "publicStatusCode": detail.get("statusCode"),
        "publicStatusMessage": detail.get("statusMsg"),
    }


async def public_profile_page(username: str, ms_token: str, proxy: str) -> dict[str, Any]:
    headers = {
        "accept-language": "en-US,en;q=0.9",
        "cookie": f"msToken={ms_token}" if ms_token else "",
        "user-agent": (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/141.0.0.0 Safari/537.36"
        ),
    }
    async with httpx.AsyncClient(
        headers=headers,
        proxy=proxy or None,
        follow_redirects=True,
        timeout=30,
    ) as client:
        response = await client.get(f"https://www.tiktok.com/@{username}")
        response.raise_for_status()
    profile = profile_from_html(response.text)
    if profile is None:
        raise RuntimeError(
            "TikTok trả trang xác minh thay vì dữ liệu hồ sơ công khai."
        )
    return profile


async def public_posts_page(
    username: str,
    sec_uid: str,
    count: int,
    ms_token: str,
    proxy: str,
) -> list[dict[str, Any]]:
    """Read durable profile posts from TikTok's creator item-list endpoint."""
    headers = {
        "accept-language": "en-US,en;q=0.9",
        "cookie": f"msToken={ms_token}" if ms_token else "",
        "referer": f"https://www.tiktok.com/@{username}",
        "user-agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/141.0.0.0 Safari/537.36"
        ),
    }
    device_id = "".join(str(random.randint(0, 9)) for _ in range(19))
    cursor = int(time.time() * 1000)
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    async with httpx.AsyncClient(
        headers=headers,
        proxy=proxy or None,
        follow_redirects=True,
        timeout=30,
    ) as client:
        while len(items) < count:
            query = {
                "aid": "1988",
                "app_language": "en",
                "app_name": "tiktok_web",
                "browser_language": "en-US",
                "browser_name": "Mozilla",
                "browser_online": "true",
                "browser_platform": "Win32",
                "browser_version": "5.0 (Windows)",
                "channel": "tiktok_web",
                "cookie_enabled": "true",
                "count": str(min(15, count - len(items))),
                "cursor": str(cursor),
                "device_id": device_id,
                "device_platform": "web_pc",
                "focus_state": "true",
                "from_page": "user",
                "history_len": "2",
                "is_fullscreen": "false",
                "is_page_visible": "true",
                "language": "en",
                "os": "windows",
                "region": "VN",
                "screen_height": "1080",
                "screen_width": "1920",
                "secUid": sec_uid,
                "type": "1",
                "tz_name": "Asia/Saigon",
                "verifyFp": f"verify_{random.randint(1_000_000, 9_999_999)}",
                "webcast_language": "en",
            }
            response = await client.get(
                "https://www.tiktok.com/api/creator/item_list/", params=query
            )
            response.raise_for_status()
            payload = response.json()
            batch = payload.get("itemList") if isinstance(payload, dict) else None
            if not isinstance(batch, list):
                raise RuntimeError("TikTok không trả danh sách bài đăng công khai.")
            added = 0
            for item in batch:
                if not isinstance(item, dict):
                    continue
                item_id = str(item.get("id") or "").strip()
                if not item_id or item_id in seen:
                    continue
                seen.add(item_id)
                items.append(item)
                added += 1
                if len(items) >= count:
                    break
            if not payload.get("hasMorePrevious") or not added or not batch:
                break
            next_time = integer(batch[-1].get("createTime"))
            if next_time is None:
                break
            next_cursor = next_time * 1000
            if next_cursor >= cursor:
                break
            cursor = next_cursor
    return items


async def public_browser_page(
    username: str,
    count: int,
    ms_token: str,
    proxy: str,
    browser_name: str,
    executable_path: str | None,
) -> dict[str, Any]:
    """Resolve TikTok's WAF and capture profile, posts and stories once."""
    posts: list[dict[str, Any]] = []
    stories: list[dict[str, Any]] = []
    response_tasks: list[asyncio.Task[None]] = []

    async def capture(response: Response) -> None:
        is_story = "/api/story/item_list/" in response.url
        is_post = any(
            marker in response.url
            for marker in ("/api/post/item_list/", "/api/creator/item_list/")
        )
        if not is_story and not is_post:
            return
        try:
            payload = await response.json()
        except Exception:
            return
        candidates = payload.get("itemList") if isinstance(payload, dict) else None
        if isinstance(candidates, list):
            target = stories if is_story else posts
            target.extend(item for item in candidates if isinstance(item, dict))

    async with async_playwright() as playwright:
        browser_type = getattr(playwright, browser_name, playwright.chromium)
        launch_options: dict[str, Any] = {
            "headless": True,
            "args": [
                "--mute-audio",
                "--disable-blink-features=AutomationControlled",
            ],
        }
        if executable_path:
            launch_options["executable_path"] = executable_path
        if proxy:
            launch_options["proxy"] = proxy_settings(proxy)
        browser = await browser_type.launch(**launch_options)
        try:
            context = await browser.new_context(
                locale="en-US",
                user_agent=(
                    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/141.0.0.0 Safari/537.36"
                ),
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

            async def block_media(route: Any) -> None:
                if route.request.resource_type in {"media", "font"}:
                    await route.abort()
                else:
                    await route.continue_()

            await page.route("**/*", block_media)
            page.on(
                "response",
                lambda response: response_tasks.append(
                    asyncio.create_task(capture(response))
                ),
            )
            await page.goto(
                f"https://www.tiktok.com/@{username}",
                wait_until="domcontentloaded",
                timeout=45_000,
            )
            try:
                await page.locator(
                    "script#__UNIVERSAL_DATA_FOR_REHYDRATION__"
                ).wait_for(state="attached", timeout=20_000)
            except Exception:
                pass
            # The hydrated profile appears before TikTok finishes its signed
            # post/story requests. Give those responses time to arrive.
            await page.wait_for_timeout(6_000)
            scroll_rounds = max(1, min(6, (count + 23) // 24))
            for _ in range(scroll_rounds - 1):
                await page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
                await page.wait_for_timeout(1_200)
            html = await page.content()
            if response_tasks:
                await asyncio.gather(*response_tasks, return_exceptions=True)
        finally:
            await browser.close()

    def unique_items(items: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
        unique: dict[str, dict[str, Any]] = {}
        for item in items:
            item_id = str(item.get("id") or "").strip()
            if item_id and item_id not in unique:
                unique[item_id] = item
            if len(unique) >= limit:
                break
        return list(unique.values())

    return {
        "profile": profile_from_html(html),
        "posts": unique_items(posts, count),
        "stories": unique_items(stories, min(count, 20)),
    }


async def load_public_posts(
    username: str, sec_uid: str, count: int, ms_token: str, proxy: str,
    browser_posts: list[dict[str, Any]], expected: int | None, restricted: bool,
) -> list[dict[str, Any]]:
    """Retry an unexpectedly empty feed once, keeping any posts already seen."""
    posts: dict[str, dict[str, Any]] = {}
    retry_empty = bool(expected and sec_uid and not restricted)
    for attempt in range(2):
        if attempt:
            await asyncio.sleep(1)
        try:
            # Only the retry gets an extra time budget, within the worker timeout.
            request = public_posts_page(username, sec_uid, count, ms_token, proxy)
            if attempt:
                batch = await asyncio.wait_for(request, timeout=15)
            else:
                batch = await request
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code < 500:
                retry_empty = False
            batch = []
        except (httpx.TransportError, ValueError, RuntimeError, asyncio.TimeoutError):
            batch = []
        for item in [*batch, *browser_posts]:
            item_id = str(item.get("id") or "").strip()
            author = item.get("author")
            handle = author.get("uniqueId") if isinstance(author, dict) else None
            if item_id and (not handle or str(handle).casefold() == username.casefold()):
                posts.setdefault(item_id, item)
        if posts or not retry_empty:
            break
    return list(posts.values())[:count]


async def collect(username: str, count: int) -> dict[str, Any]:
    ms_token = os.getenv("TIKTOK_MS_TOKEN", "").strip()
    browser = os.getenv("TIKTOK_PUBLIC_COMMENTS_BROWSER", "chromium").strip() or "chromium"
    executable_path = os.getenv("TIKTOK_PUBLIC_COMMENTS_BROWSER_PATH", "").strip() or None
    proxy = os.getenv("TIKTOK_PUBLIC_COMMENTS_PROXY", "").strip()
    warnings: list[str] = []
    raw_profile: dict[str, Any] | None = None
    profile_error: Exception | None = None
    try:
        raw_profile = await public_profile_page(username, ms_token, proxy)
    except Exception as error:
        profile_error = error

    browser_data: dict[str, Any] = {"profile": None, "posts": [], "stories": []}
    browser_error: Exception | None = None
    try:
        browser_data = await public_browser_page(
            username,
            count,
            ms_token,
            proxy,
            browser,
            executable_path,
        )
    except Exception as error:
        browser_error = error

    raw_profile = raw_profile or browser_data.get("profile")
    if raw_profile is None:
        detail = browser_error or profile_error
        if detail and "Không tìm thấy kênh TikTok" in str(detail):
            raise RuntimeError(str(detail))
        raise RuntimeError(
            "TikTok đang chặn trang hồ sơ bằng bước xác minh; "
            "worker trình duyệt cũng không lấy được dữ liệu"
            + (f": {detail}" if detail else ".")
        )

    videos: list[dict[str, Any]] = []
    user_info = raw_profile.get("userInfo") or {}
    profile = user_info.get("user") or raw_profile.get("user") or raw_profile
    canonical_username = str(profile.get("uniqueId") or username).strip()
    sec_uid = str(profile.get("secUid") or "").strip()
    stats = user_info.get("stats") or raw_profile.get("stats") or {}
    expected_videos = integer(stats.get("videoCount"))
    public_status = integer(raw_profile.get("publicStatusCode"))
    restricted = public_status == 10222 or bool(profile.get("privateAccount"))
    public_posts = await load_public_posts(
        canonical_username, sec_uid, count, ms_token, proxy,
        browser_data.get("posts") or [], expected_videos, restricted,
    )
    post_sync_complete = bool(public_posts) or expected_videos == 0
    for item in public_posts:
        normalized = normalize_video(item, canonical_username, "POST")
        if normalized is not None:
            videos.append(normalized)

    public_stories = browser_data.get("stories") or []
    story_sync_complete = browser_error is None
    for item in public_stories:
        normalized = normalize_video(item, canonical_username, "STORY")
        if normalized is not None:
            videos.append(normalized)

    post_count = sum(video["sourceType"] == "POST" for video in videos)
    if not post_count and restricted:
        warnings.append(
            "Kênh TikTok đang giới hạn quyền xem nên không thể đọc danh sách video công khai."
        )
    elif not post_count and expected_videos:
        warnings.append(
            "Đã đọc hồ sơ nhưng chưa nhận được danh sách bài đăng từ TikTok. Hãy thử đồng bộ lại sau."
        )

    return {
        "profile": {
            "userId": str(profile.get("id") or "").strip() or None,
            "secUid": str(profile.get("secUid") or "").strip() or None,
            "username": canonical_username,
            "displayName": str(profile.get("nickname") or canonical_username),
            "avatarUrl": (
                first_url(profile.get("avatarLarger"))
                or first_url(profile.get("avatarMedium"))
                or first_url(profile.get("avatarThumb"))
            ),
            "followerCount": integer(stats.get("followerCount")),
            "followingCount": integer(stats.get("followingCount")),
            "likesCount": integer(stats.get("heartCount") or stats.get("heart")),
            "videoCount": integer(stats.get("videoCount")),
        },
        "videos": videos,
        "requested": count,
        "truncated": post_count >= count,
        "transport": "TikTok public endpoints + muted headless browser",
        "postSyncComplete": post_sync_complete,
        "storySyncComplete": story_sync_complete,
        "warnings": warnings,
    }


async def main() -> None:
    try:
        payload = json.load(sys.stdin)
        username = str(payload.get("username") or "").strip().lstrip("@")
        count = int(payload.get("count") or 30)
    except (json.JSONDecodeError, TypeError, ValueError) as error:
        fail(f"Dữ liệu đầu vào của TikTok channel worker không hợp lệ: {error}")
    if not username or len(username) > 64 or any(char not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._" for char in username):
        fail("TikTok username không hợp lệ.")
    if count < 1 or count > 500:
        fail("Số video mỗi lượt phải từ 1 đến 500.")
    try:
        result = await collect(username, count)
    except Exception as error:
        fail(
            "Không thể đọc kênh TikTok công khai bằng thư viện: "
            f"{type(error).__name__}: {error}"
        )
    json.dump(result, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    asyncio.run(main())
