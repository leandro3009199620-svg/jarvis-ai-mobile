import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brokerSettings, brokerToken } from '../src/broker.mjs';
import { issue } from '../server/worker.mjs';

const origin = 'https://example.github.io';
const address = 'https://jarvis.example.com/live-token';
const code = 'local-test-code-with-at-least-32-characters';
const env = {
  APP_ORIGIN: origin, ACCESS_CODE: code, GEMINI_API_KEY: 'server-only-gemini-key',
  TOKEN_LIMIT: { limit: async () => ({ success: true }) }
};
const request = (input = code, site = origin, method = 'POST') =>
  new Request(address, { method, headers: { Origin: site, Authorization: 'Bearer ' + input } });
const forbidden = () => assert.fail('The Google endpoint should not be called');

test('authorizes the configured installation and requires private access before calling Google', async () => {
  assert.equal((await issue(request(code, 'https://other.example'), env, forbidden)).status, 403);
  assert.equal((await issue(request('wrong'), env, forbidden)).status, 401);
  assert.equal((await issue(request('different-access-code-with-32-characters'), env, forbidden)).status, 401);
  const preflight = await issue(request(code, origin, 'OPTIONS'), env, forbidden);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
});

test('emits one-use Live tokens and omits issuer credentials from the response', async () => {
  const response = await issue(request(), env, async (url, init) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1alpha/auth_tokens');
    assert.equal(init.headers['x-goog-api-key'], env.GEMINI_API_KEY);
    const body = JSON.parse(init.body);
    assert.equal(body.uses, 1);
    assert.ok(Date.parse(body.newSessionExpireTime) < Date.parse(body.expireTime));
    return Response.json({ name: 'auth_tokens/test-token-only', other: env.GEMINI_API_KEY });
  });
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { token: 'auth_tokens/test-token-only' });
  const limited = { ...env, TOKEN_LIMIT: { limit: async () => ({ success: false }) } };
  assert.equal((await issue(request(), limited, forbidden)).status, 429);
});

test('posts only the access code to the configured issuer, without following redirects', async () => {
  assert.equal(brokerSettings('http://example.com/live-token', code), null);
  assert.equal(brokerSettings(address + '?secret=yes', code), null);
  const token = await brokerToken(brokerSettings(address, code), new AbortController().signal, async (url, init) => {
    assert.equal(url, address);
    assert.equal(init.headers.Authorization, 'Bearer ' + code);
    assert.equal(init.redirect, 'error');
    return Response.json({ token: 'auth_tokens/test-token-only' });
  });
  assert.equal(token, 'auth_tokens/test-token-only');
});
