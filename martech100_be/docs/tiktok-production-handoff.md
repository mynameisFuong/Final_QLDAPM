# TikTok production handoff — Martech100 Social Hub

- TikTok Developer App ID: `7691462185440282676`
- Sandbox ID: `7691414038101788693`

The App ID and Sandbox ID are identifiers, not OAuth Client Key/Secret. Obtain
the OAuth credentials from the Credentials section of the matching environment.

## Public URLs

- Website: `https://martech.zenix.com.vn/about`
- Terms: `https://martech.zenix.com.vn/terms`
- Privacy: `https://martech.zenix.com.vn/privacy`
- Login Kit callback: `https://martech.zenix.com.vn/api/tiktok/oauth/callback`
- Optional Business callback: `https://martech.zenix.com.vn/api/tiktok/business/oauth/callback/`

The Terms and Privacy pages must be public. The website must visibly link to
both pages. Verify ownership of `martech.zenix.com.vn` in TikTok URL properties.

## TikTok for Developers configuration

Select Web and add Login Kit plus Display API. Request only:

- `user.info.basic`
- `user.info.profile`
- `user.info.stats`
- `video.list`

Add `video.publish` only after Content Posting API / Direct Post is approved,
then set `TIKTOK_POSTING_ENABLED=true` and reconnect every publishing account.

Production credentials must come from the Production tab. Do not reuse or mix
Sandbox credentials. Sandbox connections work only for accepted Target Users.

## Secrets and runtime configuration

Use `martech100_be/.env.production.example` and
`martech100_fe/production.env.example` as deployment checklists. Client Secret
belongs only on the backend. Do not send it in chat or commit it.

Preserve the existing production `TOKEN_ENCRYPTION_KEY`. Changing it makes all
stored provider tokens unreadable. Preserve `AUTH_SECRET`, `JWT_SECRET`, and
database credentials as well unless a coordinated rotation is intended.

After changing the backend environment, regenerate Prisma, deploy migrations,
build, and restart the backend with refreshed environment variables. Build and
restart the frontend after changing its environment.

## Team connection flow

1. The account owner signs in to Martech100.
2. Open TikTok accounts and choose Connect TikTok.
3. Sign in to the intended TikTok account directly on TikTok.
4. Approve the requested scopes.
5. Return to Martech100 and run Sync.
6. Verify profile, statistics, and videos.

Never collect a TikTok password, OTP, access token, refresh token, or cookies.
One successful connection stores an encrypted shared credential in the backend
database; other authorized Martech100 users do not reconnect the same channel.

## Production verification

Before inviting the team, verify:

- TikTok app status is Live, or the account is an accepted Sandbox Target User.
- Portal, backend, and frontend callback URLs match exactly.
- `/terms` and `/privacy` return HTTP 200 without authentication.
- The backend reports TikTok `configured: true`.
- One account completes OAuth and the first sync successfully.
- The production logs contain no Client Secret, access token, or refresh token.
