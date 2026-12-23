import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { OAuthCallbackQueryDto } from '../fb-token/dto/oauth-callback-query.dto';

function signature(payload: string, key: string) {
  return createHmac('sha256', key)
    .update('facebook:local:' + payload)
    .digest('base64url');
}

export function facebookState(ttlSeconds: number, env = process.env) {
  const nonce = randomBytes(32).toString('base64url');
  if (env.FB_LOCAL_CALLBACK_MODE !== 'local') return nonce;
  const key = env.FB_LOCAL_CALLBACK_KEY;
  if (!key || !/^[a-f0-9]{64}$/.test(key))
    throw new Error('Invalid Facebook relay key');
  const payload = nonce + '.' + (Date.now() + ttlSeconds * 1000);
  return payload + '.' + signature(payload, key);
}

// Only the HTTPS receiver forwards signed local sessions. The local backend
// still checks the single-use state in its own DB before exchanging the code.
export function facebookLoopback(
  query: OAuthCallbackQueryDto,
  env = process.env,
) {
  const key = env.FB_LOCAL_CALLBACK_KEY;
  if (
    env.FB_LOCAL_CALLBACK_MODE !== 'receiver' ||
    !key ||
    !/^[a-f0-9]{64}$/.test(key)
  )
    return;
  const { state, code, error } = query;
  if (!state || !/^[\w-]{43}\.\d{13}\.[\w-]{43}$/.test(state)) return;
  const [nonce, expires, mac] = state.split('.');
  if (Number(expires) <= Date.now()) return;
  const expected = signature(nonce + '.' + expires, key);
  if (!timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return;
  const url = new URL('http://127.0.0.1:3031/api/v1/facebook/oauth/callback');
  url.searchParams.set('state', state);
  if (error) url.searchParams.set('error', 'access_denied');
  else if (code) url.searchParams.set('code', code);
  else return;
  return url.toString();
}
