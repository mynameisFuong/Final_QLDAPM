import 'reflect-metadata';
import { validate } from './env.validation';

const environment = {
  NODE_ENV: 'test',
  PORT: '4000',
  API_PREFIX: 'api/v1',
  DATABASE_URL: 'mysql://offline:offline@127.0.0.1:1/offline',
  JWT_SECRET: 'test-secret',
  FB_APP_ID: 'test-app',
  FB_APP_SECRET: 'secret',
  ADMIN_COOKIE_SECRET: 'test-cookie',
  TOKEN_ENCRYPTION_KEY: '07'.repeat(32),
  CORS_ALLOWED_ORIGINS: 'http://localhost:3030',
  FB_REDIRECT_URI: 'http://localhost:4000/api/v1/facebook/oauth/callback',
  FB_OAUTH_RESULT_REDIRECT_URI: 'http://localhost:3030/settings/facebook',
  ZALO_PERSONAL_CONNECTOR_ENABLED: 'false',
};
describe('Facebook environment validation', () => {
  it('accepts MySQL and local frontend/backend URLs', () =>
    expect(validate(environment).PORT).toBe(4000));
  it.each([
    ['DATABASE_URL', 'postgresql://user:secret@localhost/db'],
    ['CORS_ALLOWED_ORIGINS', '*'],
    ['CORS_ALLOWED_ORIGINS', 'https://example.com/path'],
    ['FB_REDIRECT_URI', 'http://public.example.com/callback'],
    ['FB_OAUTH_RESULT_REDIRECT_URI', 'https://user:secret@example.com/result'],
    [
      'FB_OAUTH_RESULT_REDIRECT_URI',
      'https://example.com/result?access_token=secret',
    ],
    ['TOKEN_ENCRYPTION_KEY', 'invalid-secret-key'],
    ['ZALO_PERSONAL_CONNECTOR_ENABLED', 'yes'],
    ['ZALO_BULK_WORKER_ENABLED', 'yes'],
  ])('rejects unsafe %s without printing its value', (name, value) => {
    try {
      validate({ ...environment, [name]: value });
      throw new Error('Expected validation failure');
    } catch (error) {
      expect((error as Error).message).toMatch(/Invalid/);
      expect((error as Error).message).not.toContain(value);
      expect((error as Error).message).not.toContain(
        'Expected validation failure',
      );
    }
  });
});
