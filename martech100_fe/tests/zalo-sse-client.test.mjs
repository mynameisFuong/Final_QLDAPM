import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
const source = await readFile(new URL("../src/lib/sse-client.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { consumeEventStream } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
test("SSE does not treat the login HTML redirect as a connected stream", async () => {
  const original = globalThis.fetch;
  let opened = false;
  globalThis.fetch = async () => new Response("<html>login</html>", { headers: { "content-type": "text/html" } });
  try { await assert.rejects(consumeEventStream("/stream", { signal: new AbortController().signal, onOpen: () => { opened = true; }, onEvent: () => {} }), /not an event stream/); assert.equal(opened, false); }
  finally { globalThis.fetch = original; }
});
test("SSE parses an actual event frame split across transport chunks", async () => {
  const original = globalThis.fetch;
  const encoder = new TextEncoder();
  const frames = ["event: message:", "new\r\ndata: {\"conversationId\":\"stored-id\"}\r\n", "\r\n"];
  globalThis.fetch = async () => new Response(new ReadableStream({ start(c) { frames.forEach(x => c.enqueue(encoder.encode(x))); c.close(); } }), { headers: { "content-type": "text/event-stream" } });
  const events = [];
  try { await consumeEventStream("/stream", { signal: new AbortController().signal, onEvent: e => events.push(e) }); assert.deepEqual(events, [{ type: "message:new", id: undefined, data: { conversationId: "stored-id" } }]); }
  finally { globalThis.fetch = original; }
});
