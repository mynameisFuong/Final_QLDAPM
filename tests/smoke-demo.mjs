import assert from 'node:assert/strict';

const base = 'http://127.0.0.1:' + (process.env.PORT || 3030);
assert.ok(process.env.DEMO_PASSWORD);
async function request(path, options) {
  const response = await fetch(base + path, {
    signal: AbortSignal.timeout(15000), redirect: 'error', ...options,
  });
  console.log(path, response.status);
  assert.equal(response.status, 200);
  return response;
}

await request('/api/v1/health/ready');
await request('/login');
const login = await request('/api/v1/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'demo', password: process.env.DEMO_PASSWORD }),
});
const { access_token } = await login.json();
assert.ok(access_token);
const orgs = await request('/api/v1/organizations/me', {
  headers: { Authorization: 'Bearer ' + access_token },
});
assert.ok((await orgs.text()).includes('QLDAPM Demo'));
