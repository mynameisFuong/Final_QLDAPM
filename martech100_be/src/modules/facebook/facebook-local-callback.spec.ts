import { facebookState, facebookLoopback } from './facebook-local-callback';

const local = {
  FB_LOCAL_CALLBACK_MODE: 'local',
  FB_LOCAL_CALLBACK_KEY: 'a'.repeat(64),
};
const receiver = { ...local, FB_LOCAL_CALLBACK_MODE: 'receiver' };

it('only forwards signed local callbacks to the fixed loopback endpoint', () => {
  const state = facebookState(600, local);
  const query = { state, code: 'a+b&url=external' };
  const url = new URL(facebookLoopback(query, receiver)!);
  expect(url.origin + url.pathname).toBe(
    'http://127.0.0.1:3031/api/v1/facebook/oauth/callback',
  );
  expect(url.searchParams.get('code')).toBe(query.code);
  expect(facebookLoopback(query, local)).toBeUndefined();
  expect(facebookLoopback(query, {})).toBeUndefined();
});

it('keeps VPS, expired and invalid states out of loopback', () => {
  const state = facebookState(600, local);
  for (const value of [
    facebookState(600, receiver),
    facebookState(-1, local),
    state.slice(0, -1) + (state.endsWith('a') ? 'b' : 'a'),
  ]) {
    expect(
      facebookLoopback({ state: value, code: 'code' }, receiver),
    ).toBeUndefined();
  }
});

it('forwards cancellation without a code', () => {
  const state = facebookState(600, local);
  const url = new URL(
    facebookLoopback({ state, error: 'denied', code: 'unused' }, receiver)!,
  );
  expect(url.searchParams.get('error')).toBe('access_denied');
  expect(url.searchParams.has('code')).toBe(false);
});
