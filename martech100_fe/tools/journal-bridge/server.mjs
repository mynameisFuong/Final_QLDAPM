import { createServer } from "node:http";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { captureArgs, jpegParser, loadEnv, readConfig } from "./config.mjs";

const execute = promisify(execFile);
const probePath = fileURLToPath(new URL("./probe.ps1", import.meta.url));

export async function probeWindows() {
  const { stdout } = await execute("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", probePath], { windowsHide: true, timeout: 8000, maxBuffer: 128 * 1024 });
  return JSON.parse(stdout.replace(/^\uFEFF/, ""));
}

export function createBridge(config, dependencies = {}) {
  const probe = dependencies.probe ?? probeWindows;
  const launch = dependencies.spawn ?? spawn;
  const run = dependencies.execute ?? execute;
  const platform = dependencies.platform ?? process.platform;
  const clients = new Set();
  let capture = null, latest = null, lastFrameAt = null, startingAt = 0, retryAt = 0;
  let target = null, probing = false, closed = false, ffmpegReady = false;
  let status = { state: "STARTING", message: "Đang kiểm tra AirServer và ffmpeg." };

  function stopCapture() {
    const child = capture; capture = null;
    child?.kill(); latest = null; lastFrameAt = null;
    const active = [...clients];
    clients.clear();
    for (const client of active) client.end();
  }
  function startCapture() {
    if (capture || !clients.size || !target || !ffmpegReady || Date.now() < retryAt || closed) return;
    status = { state: "WAITING", message: "Đang chờ frame đầu tiên từ AirServer." };
    startingAt = Date.now();
    const child = launch(config.ffmpeg, captureArgs(config, target), { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    capture = child;
    const accept = jpegParser((frame) => {
      if (capture !== child) return;
      latest = frame; lastFrameAt = Date.now();
      status = { state: "LIVE", message: "Đang phát cửa sổ/vùng AirServer; trạng thái iPhone không được xác minh tự động." };
      for (const client of clients) {
        // Slow clients skip frames instead of accumulating an unbounded video queue.
        if (client.destroyed || client.writableLength > 1024 * 1024) continue;
        client.write(Buffer.concat([Buffer.from(`--journal\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`), frame, Buffer.from("\r\n")]));
      }
    });
    child.stdout.on("data", accept);
    let diagnostic = "";
    child.stderr.on("data", (chunk) => { diagnostic = (diagnostic + chunk.toString()).slice(-1500); });
    const failed = () => {
      if (capture !== child) return;
      stopCapture(); retryAt = Date.now() + 5000;
      status = { state: "CAPTURE_ERROR", message: "Không capture được AirServer. Giữ cửa sổ mở, không thu nhỏ; kiểm tra title hoặc cấu hình region.", diagnostic };
    };
    child.on("error", failed); child.on("exit", failed);
  }

  async function check() {
    if (probing || closed) return;
    probing = true;
    try {
      if (platform !== "win32") { status = { state: "UNSUPPORTED", message: "Bridge capture này chỉ hỗ trợ Windows." }; return; }
      if (!ffmpegReady) {
        try { await run(config.ffmpeg, ["-version"], { windowsHide: true, timeout: 4000, maxBuffer: 128 * 1024 }); ffmpegReady = true; }
        catch { status = { state: "FFMPEG_MISSING", message: "Chưa tìm thấy ffmpeg. Cài ffmpeg hoặc đặt JOURNAL_FFMPEG_PATH rồi khởi động lại bridge." }; return; }
      }
      const found = await probe();
      const candidates = found.windows.filter((window) => !window.minimized);
      const exact = candidates.filter((window) => window.title === config.title);
      const matches = exact.length ? exact : candidates.filter((window) => window.title.toLowerCase().includes(config.title.toLowerCase()));
      const next = config.mode === "region" && found.running ? { title: "region" } : matches.length === 1 ? matches[0] : null;
      if (!next) {
        stopCapture(); target = null;
        status = !found.running ? { state: "AIRSERVER_NOT_FOUND", message: "Không tìm thấy AirServer đang chạy." }
          : matches.length > 1 ? { state: "WINDOW_AMBIGUOUS", message: "Có nhiều cửa sổ AirServer. Đặt JOURNAL_WINDOW_TITLE chính xác để tránh capture nhầm." }
          : { state: "WAITING", message: "Chưa có cửa sổ phản chiếu khả dụng. Kết nối iPhone hoặc mở lại cửa sổ AirServer, không thu nhỏ." };
        return;
      }
      if (target?.title !== next.title) stopCapture();
      target = next;
      if (capture && Date.now() - (lastFrameAt ?? startingAt) > 10000) {
        stopCapture(); retryAt = Date.now() + 5000;
        status = { state: "CAPTURE_ERROR", message: "Stream không nhận được frame mới. Kiểm tra AirServer rồi làm mới kết nối." };
      }
      if (!capture && Date.now() >= retryAt) status = { state: "READY", message: "AirServer sẵn sàng capture. Kết nối iPhone và mở Nhật ký trên điện thoại nếu chưa phản chiếu." };
      startCapture();
    } catch { stopCapture(); target = null; status = { state: "PROBE_ERROR", message: "Không kiểm tra được cửa sổ AirServer trên Windows." }; }
    finally { probing = false; }
  }

  const server = createServer((request, response) => {
    const host = request.headers.host;
    if (![`${config.host}:${config.port}`, `localhost:${config.port}`].includes(host)) { response.writeHead(403).end(); return; }
    const origin = request.headers.origin;
    if (origin && !config.origins.includes(origin)) { response.writeHead(403).end(); return; }
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cross-Origin-Resource-Policy", "same-site");
    if (origin) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Vary", "Origin");
      response.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      response.setHeader("Access-Control-Allow-Private-Network", "true");
    }
    if (request.method === "OPTIONS") { response.writeHead(204).end(); return; }
    if (request.method !== "GET") { response.writeHead(405, { Allow: "GET, OPTIONS" }).end(); return; }
    const url = new URL(request.url, `http://${config.host}:${config.port}`);
    if (["/health", "/status"].includes(url.pathname)) {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ service: "martech100-journal-bridge", version: 1, ...status, localOnly: true, recording: false, iphoneConnection: "UNKNOWN", captureMode: config.mode, windowTitle: target?.title ?? null, lastFrameAt, viewers: clients.size, ffmpegReady }));
      return;
    }
    if (url.pathname !== "/stream.mjpeg") { response.writeHead(404).end(); return; }
    // Require explicit approved browser Origin even for image requests; block arbitrary sites embedding capture.
    if (!origin) { response.writeHead(403).end("Approved Origin required"); return; }
    if (!target || !ffmpegReady || Date.now() < retryAt) { response.writeHead(503).end("Capture not ready"); return; }
    if (clients.size >= 4) { response.writeHead(429).end("Too many viewers"); return; }
    response.writeHead(200, { "Content-Type": "multipart/x-mixed-replace; boundary=journal" });
    response.flushHeaders(); clients.add(response);
    response.on("close", () => {
      if (!clients.delete(response)) return;
      if (!clients.size) { stopCapture(); if (target) status = { state: "READY", message: "Đã dừng capture vì không còn người xem." }; }
    });
    if (latest) response.write(Buffer.concat([Buffer.from(`--journal\r\nContent-Type: image/jpeg\r\nContent-Length: ${latest.length}\r\n\r\n`), latest, Buffer.from("\r\n")]));
    startCapture();
  });
  const timer = setInterval(() => void check(), 3000);
  timer.unref();
  return { server, check, close: () => { closed = true; clearInterval(timer); stopCapture(); server.close(); server.closeAllConnections(); } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = readConfig(loadEnv());
  const bridge = createBridge(config);
  bridge.server.on("error", (error) => { console.error(`Journal bridge: ${error.message}`); bridge.close(); process.exitCode = 1; });
  bridge.server.listen(config.port, config.host, () => {
    console.log(`Journal bridge local-only: http://${config.host}:${config.port} · Ctrl+C để dừng · không ghi hình`);
    void bridge.check();
  });
  process.once("SIGINT", () => bridge.close());
  process.once("SIGTERM", () => bridge.close());
}
