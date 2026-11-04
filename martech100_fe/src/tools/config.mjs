import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export function loadEnv(root = process.cwd(), env = process.env) {
  try {
    for (const line of readFileSync(resolve(root, ".env.local"), "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*(JOURNAL_[A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (!match || env[match[1]] !== undefined) continue;
      const value = match[2];
      env[match[1]] = /^(['"]).*\1$/.test(value) ? value.slice(1, -1) : value.replace(/\s+#.*$/, "");
    }
  } catch (error) { if (error.code !== "ENOENT") throw error; }
  return env;
}

function integer(env, key, fallback, min, max) {
  const raw = env[key] ?? fallback;
  const value = Number(raw);
  if (raw === "" || !Number.isInteger(value) || value < min || value > max) throw new Error(`${key} phải là số nguyên trong ${min}…${max}.`);
  return value;
}

export function readConfig(env = process.env) {
  const mode = env.JOURNAL_CAPTURE_MODE ?? "window";
  if (!["window", "region"].includes(mode)) throw new Error("JOURNAL_CAPTURE_MODE chỉ hỗ trợ window hoặc region.");
  const origins = (env.JOURNAL_ALLOWED_ORIGINS ?? "http://localhost:3030,http://127.0.0.1:3030").split(",").map((s) => s.trim());
  for (const origin of origins) {
    const url = new URL(origin);
    if (!["http:", "https:"].includes(url.protocol) || !["localhost", "127.0.0.1"].includes(url.hostname) || url.origin !== origin) throw new Error("JOURNAL_ALLOWED_ORIGINS chỉ chấp nhận origin localhost/127.0.0.1, không wildcard hay internet.");
  }
  const title = env.JOURNAL_WINDOW_TITLE ?? "AirServer";
  if (!title.trim() || title.length > 256) throw new Error("JOURNAL_WINDOW_TITLE không hợp lệ.");
  return {
    host: "127.0.0.1",
    port: integer(env, "JOURNAL_BRIDGE_PORT", 3901, 1024, 65535), mode, title,
    ffmpeg: env.JOURNAL_FFMPEG_PATH ?? "ffmpeg",
    fps: integer(env, "JOURNAL_CAPTURE_FPS", 10, 1, 20), origins,
    region: mode === "region" ? {
      x: integer(env, "JOURNAL_CAPTURE_X", undefined, -32768, 32767),
      y: integer(env, "JOURNAL_CAPTURE_Y", undefined, -32768, 32767),
      width: integer(env, "JOURNAL_CAPTURE_WIDTH", undefined, 32, 7680),
      height: integer(env, "JOURNAL_CAPTURE_HEIGHT", undefined, 32, 4320),
    } : null,
  };
}

export function captureArgs(config, window) {
  const input = ["-hide_banner", "-loglevel", "error", "-nostdin", "-f", "gdigrab", "-framerate", String(config.fps), "-draw_mouse", "0"];
  if (config.mode === "region") {
    const { x, y, width, height } = config.region;
    input.push("-offset_x", String(x), "-offset_y", String(y), "-video_size", `${width}x${height}`, "-i", "desktop");
  } else {
    if (!window?.title || window.minimized) throw new Error("Không có cửa sổ AirServer khả dụng.");
    input.push("-i", `title=${window.title}`);
  }
  return [...input, "-an", "-vf", "scale=w='min(1280,iw)':h=-2", "-c:v", "mjpeg", "-q:v", "5", "-threads", "2", "-f", "image2pipe", "pipe:1"];
}

/** Bounded JPEG framing; chunks may split any marker or contain several frames. */
export function jpegParser(onFrame, maxBytes = 8 * 1024 * 1024) {
  let pending = Buffer.alloc(0);
  return (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length) {
      const start = pending.indexOf(Buffer.from([0xff, 0xd8]));
      if (start < 0) { pending = pending.subarray(-1); break; }
      if (start > 0) pending = pending.subarray(start);
      const end = pending.indexOf(Buffer.from([0xff, 0xd9]), 2);
      if (end < 0) { if (pending.length > maxBytes) pending = Buffer.alloc(0); break; }
      const frame = pending.subarray(0, end + 2);
      if (frame.length <= maxBytes) onFrame(frame);
      pending = pending.subarray(end + 2);
    }
  };
}
