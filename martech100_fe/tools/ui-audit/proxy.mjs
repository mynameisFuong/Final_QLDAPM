import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Temporary, localhost-only audit proxy. Reuse the user's existing localhost
// session without exporting credentials into source, logs, or reports.
const sourcePort = Number(process.env.AUDIT_SOURCE_PORT ?? 3030);
const port = Number(process.env.AUDIT_PROXY_PORT ?? 3000);
const sessionFile = process.env.AUDIT_STORAGE_STATE ?? path.join(os.tmpdir(), 'martech-ui-audit-session.json');
let saved = false, validating = false;
const server = http.createServer(async (request, response) => {
  const cookieHeader = request.headers.cookie ?? '';
  if (!saved && !validating && cookieHeader.includes('session_token=')) {
    validating = true;
    try {
      const current = await fetch(`http://127.0.0.1:${sourcePort}/api/auth/me`, { headers: { cookie: cookieHeader } });
      if (current.ok) {
        const cookies = cookieHeader.split(';').map(pair => {
          const separator = pair.indexOf('=');
          return { name: pair.slice(0, separator).trim(), value: pair.slice(separator + 1).trim() };
        }).filter(cookie => ['session_token', 'backend_access_token'].includes(cookie.name))
          .map(cookie => ({ ...cookie, domain: 'localhost', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' }));
        await fs.writeFile(sessionFile, JSON.stringify({ cookies, origins: [] }), { mode: 0o600 });
        saved = true;
        console.log('Existing local session verified: /api/auth/me HTTP 200. Playwright session ready.');
      }
    } finally { validating = false; }
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    response.writeHead(409, { 'content-type': 'application/json' });
    response.end('{"error":"Audit: mutation blocked","message":"Audit: mutation blocked"}');
    return;
  }
  const upstream = http.request({ hostname: '127.0.0.1', port: sourcePort, path: request.url, method: request.method, headers: request.headers }, incoming => {
    response.writeHead(incoming.statusCode, incoming.headers);
    incoming.pipe(response);
  });
  upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end('Frontend unavailable'); });
  request.pipe(upstream);
});
server.on('upgrade', (request, socket, head) => {
  const upstream = net.connect(sourcePort, '127.0.0.1', () => {
    const headers = request.rawHeaders.reduce((lines, value, index) => index % 2 ? lines : [...lines, `${value}: ${request.rawHeaders[index + 1]}`], []);
    upstream.write(`${request.method} ${request.url} HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`);
    if (head.length) upstream.write(head);
    socket.pipe(upstream); upstream.pipe(socket);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
});
server.listen(port, '127.0.0.1', () => console.log(`Read-only audit proxy: localhost:${port} -> localhost:${sourcePort}`));
