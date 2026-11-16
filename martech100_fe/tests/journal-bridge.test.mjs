import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { request } from "node:http";
import { readConfig, captureArgs, jpegParser } from "../tools/journal-bridge/config.mjs";
import { createBridge } from "../tools/journal-bridge/server.mjs";

const config = () => readConfig({ JOURNAL_BRIDGE_PORT: "13901" });
async function service(t, overrides = {}) {
  const bridge = createBridge(config(), { platform: "win32", execute: async () => ({}), probe: async () => ({ running: true, windows: [{ title: "AirServer", minimized: false }] }), ...overrides });
  await new Promise((done) => bridge.server.listen(0, "127.0.0.1", done));
  t.after(() => bridge.close());
  await bridge.check();
  const port = bridge.server.address().port;
  const get = (path, headers = {}) => new Promise((done, reject) => {
    const req = request({ hostname: "127.0.0.1", port, path, headers: { Host: "127.0.0.1:13901", ...headers } }, (res) => {
      let body = ""; res.setEncoding("utf8"); res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => done({ status: res.statusCode, headers: { get: (name) => res.headers[name] ?? null }, json: async () => JSON.parse(body) }));
    }); req.on("error", reject); req.end();
  });
  return { bridge, port, get };
}

test("bridge is loopback only and region requires explicit valid bounds", () => {
  assert.equal(config().host, "127.0.0.1");
  for (const env of [{ JOURNAL_CAPTURE_MODE: "desktop" }, { JOURNAL_CAPTURE_MODE: "region" }, { JOURNAL_BRIDGE_PORT: "0" }, { JOURNAL_ALLOWED_ORIGINS: "https://example.com" }, { JOURNAL_ALLOWED_ORIGINS: "*" }]) assert.throws(() => readConfig(env));
  const region = readConfig({ JOURNAL_CAPTURE_MODE: "region", JOURNAL_CAPTURE_X: "-500", JOURNAL_CAPTURE_Y: "0", JOURNAL_CAPTURE_WIDTH: "400", JOURNAL_CAPTURE_HEIGHT: "800" });
  const args = captureArgs(region, null);
  assert.equal(args.includes("desktop"), true); assert.equal(args.at(-1), "pipe:1"); assert.equal(args.includes("-an"), true);
  const window = captureArgs(config(), { title: "AirServer & test", minimized: false });
  assert.equal(window.includes("title=AirServer & test"), true); assert.equal(window.includes("desktop"), false);
  assert.throws(() => captureArgs(config(), null));
});
test("JPEG parser handles split markers, multiple frames and bounded corrupt input", () => {
  const frames = [];
  const parse = jpegParser((frame) => frames.push(Buffer.from(frame)), 16);
  parse(Buffer.from([0, 0xff])); parse(Buffer.from([0xd8, 1, 2, 0xff])); parse(Buffer.from([0xd9, 0xff, 0xd8, 3, 0xff, 0xd9]));
  assert.deepEqual(frames.map((frame) => [...frame]), [[255, 216, 1, 2, 255, 217], [255, 216, 3, 255, 217]]);
  parse(Buffer.concat([Buffer.from([255, 216]), Buffer.alloc(30)]));
  parse(Buffer.from([255, 216, 4, 255, 217])); assert.equal(frames.length, 3);
});
test("health status is real readiness, not inferred iPhone connection or recording", async (t) => {
  const { get } = await service(t);
  const response = await get("/health"); const status = await response.json();
  assert.equal(response.status, 200); assert.equal(status.state, "READY"); assert.equal(status.iphoneConnection, "UNKNOWN"); assert.equal(status.recording, false); assert.equal(status.lastFrameAt, null);
});
test("missing ffmpeg, AirServer and ambiguous/minimized windows are distinct", async (t) => {
  const missingFfmpeg = await service(t, { execute: async () => { throw Error("missing"); } });
  assert.equal((await (await missingFfmpeg.get("/status")).json()).state, "FFMPEG_MISSING");
  const missingAirServer = await service(t, { probe: async () => ({ running: false, windows: [] }) });
  assert.equal((await (await missingAirServer.get("/status")).json()).state, "AIRSERVER_NOT_FOUND");
  const ambiguous = await service(t, { probe: async () => ({ running: true, windows: [{ title: "AirServer A" }, { title: "AirServer B" }] }) });
  assert.equal((await (await ambiguous.get("/status")).json()).state, "WINDOW_AMBIGUOUS");
  const minimized = await service(t, { probe: async () => ({ running: true, windows: [{ title: "AirServer", minimized: true }] }) });
  assert.equal((await (await minimized.get("/status")).json()).state, "WAITING");
});
test("Host and Origin checks prevent external websites accessing capture", async (t) => {
  const { get } = await service(t);
  assert.equal((await get("/status", { Host: "attacker.example:13901" })).status, 403);
  assert.equal((await get("/status", { Origin: "https://attacker.example" })).status, 403);
  assert.equal((await get("/stream.mjpeg")).status, 403);
  const good = await get("/status", { Origin: "http://localhost:3030" });
  assert.equal(good.headers.get("access-control-allow-origin"), "http://localhost:3030");
});
test("MJPEG starts on demand, frames arrive in memory, last viewer closes ffmpeg", async (t) => {
  let child, killed = false, launches = 0;
  const { get, port } = await service(t, { spawn: (_binary, args, options) => {
    launches++; assert.equal(args.at(-1), "pipe:1"); assert.equal(options.windowsHide, true);
    child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kill = () => { killed = true; return true; };
    return child;
  } });
  assert.equal(launches, 0);
  const req = request({ hostname: "127.0.0.1", port, path: "/stream.mjpeg", headers: { Host: "127.0.0.1:13901", Origin: "http://localhost:3030" } });
  t.after(() => req.destroy()); req.end();
  const response = await new Promise((done) => req.once("response", done));
  assert.match(response.headers["content-type"], /multipart\/x-mixed-replace/);
  const data = new Promise((done) => response.once("data", done));
  child.stdout.write(Buffer.from([255, 216, 1, 255, 217]));
  assert.match((await data).toString("latin1"), /Content-Type: image\/jpeg/);
  const live = await (await get("/status")).json(); assert.equal(live.state, "LIVE"); assert.equal(typeof live.lastFrameAt, "number");
  const closed = new Promise((done) => response.once("close", done)); req.destroy(); await closed;
  // A subsequent HTTP request runs after the server processes connection teardown.
  for (let i = 0; i < 10 && !killed; i++) await get("/status");
  assert.equal(killed, true);
});
