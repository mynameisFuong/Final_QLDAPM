#!/usr/bin/env python3
"""Maintain an authorized TikTok browser session and expose its msToken privately."""

from __future__ import annotations

import hmac
import json
import os
import queue
import signal
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

from playwright.sync_api import BrowserContext, Error, Page, sync_playwright


def iso_time(value: float | None = None) -> str:
    return datetime.fromtimestamp(value or time.time(), timezone.utc).isoformat()


def integer(name: str, default: int, minimum: int, maximum: int) -> int:
    try:
        value = int(os.getenv(name, str(default)))
    except ValueError:
        value = default
    return min(maximum, max(minimum, value))


def boolean(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    return default if raw is None else raw.strip().lower() in {"1", "true", "yes"}


def proxy_settings(raw: str) -> dict[str, str] | None:
    if not raw:
        return None
    parsed = urlsplit(raw)
    if parsed.scheme not in {"http", "https", "socks5"} or not parsed.hostname or not parsed.port:
        raise ValueError("TIKTOK_SESSION_PROXY must be a complete HTTP(S) or SOCKS5 URL")
    host = f"[{parsed.hostname}]" if ":" in parsed.hostname else parsed.hostname
    result = {"server": f"{parsed.scheme}://{host}:{parsed.port}"}
    if parsed.username:
        result["username"] = unquote(parsed.username)
    if parsed.password:
        result["password"] = unquote(parsed.password)
    return result


@dataclass
class SessionState:
    lock: threading.Lock = field(default_factory=threading.Lock)
    status: str = "starting"
    token: str | None = None
    expires_at: float | None = None
    authenticated: bool = False
    checked_at: float | None = None
    changed_at: float | None = None
    last_error: str | None = None
    page_url: str | None = None

    def update(self, **values: Any) -> None:
        with self.lock:
            old_token = self.token
            for key, value in values.items():
                setattr(self, key, value)
            self.checked_at = time.time()
            if self.token and self.token != old_token:
                self.changed_at = self.checked_at

    def public(self) -> dict[str, Any]:
        with self.lock:
            return {
                "status": self.status,
                "ready": self.status == "healthy" and bool(self.token),
                "authenticated": self.authenticated,
                "checkedAt": iso_time(self.checked_at) if self.checked_at else None,
                "tokenChangedAt": iso_time(self.changed_at) if self.changed_at else None,
                "expiresAt": iso_time(self.expires_at) if self.expires_at else None,
                "lastError": self.last_error,
            }

    def private(self) -> dict[str, Any]:
        result = self.public()
        with self.lock:
            result["msToken"] = self.token if result["ready"] else None
        return result


class SessionBrowser(threading.Thread):
    def __init__(
        self,
        state: SessionState,
        commands: queue.Queue[str],
        stop_event: threading.Event,
    ) -> None:
        super().__init__(name="tiktok-session-browser", daemon=True)
        self.state = state
        self.commands = commands
        self.stop_event = stop_event
        self.profile_dir = Path(os.getenv("TIKTOK_SESSION_PROFILE_DIR", "/data/profile"))
        self.screenshot_path = Path(
            os.getenv("TIKTOK_SESSION_SCREENSHOT_PATH", "/data/session.png")
        )
        self.target_url = os.getenv("TIKTOK_SESSION_TARGET_URL", "https://www.tiktok.com/")
        self.login_url = os.getenv("TIKTOK_SESSION_LOGIN_URL", "https://www.tiktok.com/login")
        self.interval = integer("TIKTOK_SESSION_CHECK_INTERVAL_SECONDS", 300, 30, 3600)
        self.renew_cooldown = integer(
            "TIKTOK_SESSION_RENEW_COOLDOWN_SECONDS", 600, 60, 86400
        )
        self.timeout_ms = integer("TIKTOK_SESSION_NAVIGATION_TIMEOUT_MS", 45000, 5000, 120000)
        self.headless = boolean("TIKTOK_SESSION_HEADLESS", True)
        self.proxy = proxy_settings(os.getenv("TIKTOK_SESSION_PROXY", "").strip())
        self.last_renewal = 0.0

    def run(self) -> None:
        self.profile_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.screenshot_path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        while not self.stop_event.is_set():
            try:
                self._run_context()
            except Exception as error:
                self.state.update(
                    status="error",
                    token=None,
                    expires_at=None,
                    authenticated=False,
                    last_error=f"{type(error).__name__}: {str(error)[:300]}",
                )
                self.stop_event.wait(30)

    def _run_context(self) -> None:
        with sync_playwright() as playwright:
            options: dict[str, Any] = {
                "headless": self.headless,
                "locale": "en-US",
                "viewport": {"width": 1280, "height": 900},
                "args": ["--mute-audio", "--autoplay-policy=user-gesture-required"],
            }
            if self.proxy:
                options["proxy"] = self.proxy
            context = playwright.chromium.launch_persistent_context(
                str(self.profile_dir), **options
            )
            try:
                page = context.pages[0] if context.pages else context.new_page()
                page.route(
                    "**/*",
                    lambda route: route.abort()
                    if route.request.resource_type in {"media", "font"}
                    else route.continue_(),
                )
                self._navigate(page, self.target_url)
                self._inspect(context, page)
                while not self.stop_event.is_set():
                    action = self._next_action()
                    if action == "login":
                        self._navigate(page, self.login_url)
                    elif action == "renew":
                        if time.time() - self.last_renewal < self.renew_cooldown:
                            self.state.update(
                                status="cooldown",
                                token=None,
                                expires_at=None,
                                last_error="Token renewal is cooling down",
                                page_url=page.url,
                            )
                            continue
                        self.last_renewal = time.time()
                        self.state.update(
                            status="refreshing",
                            token=None,
                            expires_at=None,
                            last_error=None,
                            page_url=page.url,
                        )
                        context.clear_cookies(name="msToken")
                        self._navigate(page, self.target_url)
                    else:
                        self._navigate(page, self.target_url)
                    self._inspect(context, page)
            finally:
                context.close()

    def _next_action(self) -> str:
        try:
            return self.commands.get(timeout=self.interval)
        except queue.Empty:
            return "refresh"

    def _navigate(self, page: Page, url: str) -> None:
        try:
            response = page.goto(url, wait_until="domcontentloaded", timeout=self.timeout_ms)
            page.wait_for_timeout(2500)
            if response and response.status in {403, 429}:
                self.state.update(
                    status="cooldown",
                    token=None,
                    expires_at=None,
                    authenticated=False,
                    last_error=f"TikTok returned HTTP {response.status}",
                    page_url=page.url,
                )
        except Error as error:
            self.state.update(status="error", last_error=str(error)[:300], page_url=page.url)

    def _inspect(self, context: BrowserContext, page: Page) -> None:
        now = time.time()
        cookies = context.cookies(["https://www.tiktok.com/"])
        candidates = [
            cookie
            for cookie in cookies
            if cookie.get("name") == "msToken"
            and isinstance(cookie.get("value"), str)
            and len(cookie["value"].strip()) >= 16
            and (float(cookie.get("expires", -1)) < 0 or float(cookie["expires"]) > now + 60)
        ]
        candidates.sort(key=lambda cookie: float(cookie.get("expires", -1)), reverse=True)
        token_cookie = candidates[0] if candidates else None
        authenticated = any(
            cookie.get("name") in {"sessionid", "sessionid_ss"} and cookie.get("value")
            for cookie in cookies
        )
        url = page.url.lower()
        challenged = any(part in url for part in ("captcha", "verify", "challenge"))
        status = "healthy" if token_cookie and not challenged else "needs_login"
        error = "TikTok requires verification or login" if challenged else None
        self.state.update(
            status=status,
            token=token_cookie["value"].strip() if token_cookie else None,
            expires_at=(
                float(token_cookie.get("expires", -1))
                if token_cookie and float(token_cookie.get("expires", -1)) > 0
                else None
            ),
            authenticated=authenticated,
            last_error=error,
            page_url=page.url,
        )
        if status != "healthy" or "/login" in url:
            try:
                page.screenshot(path=str(self.screenshot_path), full_page=False)
                self.screenshot_path.chmod(0o600)
            except Error:
                pass


class SessionHttpHandler(BaseHTTPRequestHandler):
    state: SessionState
    commands: queue.Queue[str]
    api_key: str
    screenshot_path: Path

    def log_message(self, fmt: str, *args: Any) -> None:
        print(f"{self.address_string()} - {fmt % args}")

    def _authorized(self) -> bool:
        supplied = self.headers.get("Authorization", "")
        expected = f"Bearer {self.api_key}"
        return bool(self.api_key) and hmac.compare_digest(supplied, expected)

    def _json(self, status: int, body: dict[str, Any]) -> None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def _require_auth(self) -> bool:
        if self._authorized():
            return True
        self._json(HTTPStatus.UNAUTHORIZED, {"error": "unauthorized"})
        return False

    def do_GET(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        if path == "/health":
            self._json(HTTPStatus.OK, self.state.public())
            return
        if path == "/v1/session":
            if not self._require_auth():
                return
            body = self.state.private()
            self._json(HTTPStatus.OK if body["ready"] else HTTPStatus.SERVICE_UNAVAILABLE, body)
            return
        if path == "/v1/screenshot":
            if not self._require_auth():
                return
            if not self.screenshot_path.is_file():
                self._json(HTTPStatus.NOT_FOUND, {"error": "screenshot_not_available"})
                return
            data = self.screenshot_path.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(data)
            return
        self._json(HTTPStatus.NOT_FOUND, {"error": "not_found"})

    def do_POST(self) -> None:  # noqa: N802
        if not self._require_auth():
            return
        path = self.path.split("?", 1)[0]
        if path == "/v1/refresh":
            self.commands.put("refresh")
            self._json(HTTPStatus.ACCEPTED, {"accepted": True})
            return
        if path == "/v1/login":
            self.commands.put("login")
            self._json(
                HTTPStatus.ACCEPTED,
                {"accepted": True, "screenshot": "/v1/screenshot"},
            )
            return
        if path == "/v1/reject":
            self.commands.put("renew")
            self._json(HTTPStatus.ACCEPTED, {"accepted": True})
            return
        self._json(HTTPStatus.NOT_FOUND, {"error": "not_found"})


def main() -> None:
    api_key = os.getenv("TIKTOK_SESSION_API_KEY", "").strip()
    if len(api_key) < 16:
        raise SystemExit("TIKTOK_SESSION_API_KEY must contain at least 16 characters")
    host = os.getenv("TIKTOK_SESSION_HOST", "0.0.0.0")
    port = integer("TIKTOK_SESSION_PORT", 8787, 1, 65535)
    screenshot_path = Path(os.getenv("TIKTOK_SESSION_SCREENSHOT_PATH", "/data/session.png"))
    state = SessionState()
    commands: queue.Queue[str] = queue.Queue()
    stop_event = threading.Event()
    browser = SessionBrowser(state, commands, stop_event)
    browser.start()

    SessionHttpHandler.state = state
    SessionHttpHandler.commands = commands
    SessionHttpHandler.api_key = api_key
    SessionHttpHandler.screenshot_path = screenshot_path
    server = ThreadingHTTPServer((host, port), SessionHttpHandler)

    def stop(_signum: int, _frame: Any) -> None:
        stop_event.set()
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    try:
        server.serve_forever(poll_interval=0.5)
    finally:
        stop_event.set()
        browser.join(timeout=15)
        server.server_close()


if __name__ == "__main__":
    main()
