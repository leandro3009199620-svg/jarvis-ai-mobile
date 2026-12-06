import { sealCredential, unsealCredential } from '../src/credentials.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Agent, declarations, endpoint, executeWebhook, shortcutURL, validateConnector } from '../src/agent.mjs';
import { Memory } from '../src/memory.mjs';
import { collectGrounding } from '../src/grounding.mjs';
import { deviceTools, filePreviewKind } from '../src/device.mjs';
import { pcm } from '../src/audio.mjs';
import { liveURL, setupMessage } from '../src/protocol.mjs';

const webhook = {
  id: 'consulta', revision: 'v1', enabled: true, kind: 'webhook', method: 'GET',
  target: 'https://example.com/webhook', description: 'Consultar status', parameters: ['dia']
};
const advertised = new Map([[webhook.id, webhook.revision]]);
const call = { id: 'call-1', name: webhook.id, args: { dia: 'hoje' } };

function agent(config = webhook, overrides = {}) {
  return new Agent({
    lookup: name => config.id === name && config,
    secret: () => '',
    approve: async () => true,
    execute: async () => ({ status: 'http_success', httpStatus: 200 }),
    handoff: () => true,
    report: () => {},
    ...overrides
  });
}

test('keeps default audio and Charon and registers only enabled functions', () => {
  const functions = declarations([webhook, { ...webhook, enabled: false }]);
  const { setup } = setupMessage('gemini-4-live', functions);
  assert.equal(setup.model, 'models/gemini-4-live');
  assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Charon');
  assert.deepEqual(setup.generationConfig.responseModalities, ['AUDIO']);
  assert.deepEqual(setup.tools[0].functionDeclarations[0].parameters.required, ['dia']);
  assert.equal(setupMessage('gemini-4-live', []).setup.tools, undefined);
  assert.equal(new URL(liveURL('x&y', 'key')).searchParams.get('key'), 'x&y');
  assert.equal(new URL(liveURL('auth_tokens/x', 'token')).searchParams.get('access_token'), 'auth_tokens/x');
});

test('validates endpoints, parameters and header names', () => {
  for (const url of ['javascript:alert(1)', 'http://example.com', 'https://a:b@example.com', 'https://example.com/?token=1']) assert.throws(() => endpoint(url));
  assert.throws(() => validateConnector({ ...webhook, parameters: ['constructor'] }));
  assert.throws(() => validateConnector({ ...webhook, authHeader: 'X-HTTP-Method-Override' }));
  assert.equal(validateConnector(webhook), webhook);
  assert.equal(shortcutURL('Minha & Saúde'), 'shortcuts://run-shortcut?name=Minha%20%26%20Sa%C3%BAde');
});

test('validates tool arguments and the authorized revision, then deduplicates calls', async () => {
  const instance = agent();
  assert.equal((await instance.handle([call], new Map()))[0].response.status, 'not_authorized');
  assert.equal((await instance.handle([{ ...call, id: '2', args: { dia: 'hoje', url: 'https://other.com' } }], advertised))[0].response.status, 'invalid_arguments');
  assert.deepEqual(await instance.handle([{ ...call, id: '3' }], advertised), [
    { id: '3', name: webhook.id, response: { status: 'http_success', httpStatus: 200 } }
  ]);
  assert.deepEqual(await instance.handle([{ ...call, id: '3' }], advertised), []);
});

test('requires confirmation for mutations and result sharing', async () => {
  for (const config of [{ ...webhook, method: 'POST' }, { ...webhook, shareResult: true }]) {
    const instance = agent(config, {
      approve: async () => false,
      execute: () => assert.fail('Denied execution')
    });
    assert.equal((await instance.handle([call], advertised))[0].response.status, 'declined');
  }
});

test('returns pending manual handoff for iPhone Shortcuts', async () => {
  const instance = agent({ ...webhook, kind: 'shortcut' });
  assert.equal((await instance.handle([{ ...call, args: {} }], advertised))[0].response.status, 'user_tap_required');
});

test('times out stalled tools and distinguishes local and server cancellation', async () => {
  const execute = () => new Promise(() => {});
  const instance = agent(webhook, { timeout: 15, execute });
  assert.equal((await instance.handle([call], advertised))[0].response.status, 'timeout');
  const local = instance.handle([{ ...call, id: '2' }], advertised);
  instance.cancel();
  assert.equal((await local)[0].response.status, 'cancelled');
  const server = instance.handle([{ ...call, id: '3' }], advertised);
  instance.cancel(['3'], 'server');
  assert.deepEqual(await server, []);
});

test('webhook confines credentials and reads only authorized bounded results', async () => {
  const config = { ...webhook, authHeader: 'X-Webhook-Auth', shareResult: true };
  const signal = new AbortController().signal;
  const result = await executeWebhook(config, call.args, 'sample-secret', signal, async (url, options) => {
    assert.equal(url.href, 'https://example.com/webhook?dia=hoje');
    assert.equal(options.headers.get('x-webhook-auth'), 'sample-secret');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    return Response.json({ message: 'OK sample-secret', hidden: 'private' });
  });
  assert.deepEqual(result, { status: 'http_success', httpStatus: 200, untrustedMessage: 'OK [omitido]' });
  assert.deepEqual(await executeWebhook(config, call.args, '', signal, () => assert.fail('Missing secret')), { status: 'auth_required' });
  assert.equal((await executeWebhook(config, call.args, 'sample-secret', signal, async () => Response.json({ message: 'x'.repeat(9000) }))).resultStatus, 'too_large');
  assert.deepEqual(await executeWebhook(config, call.args, 'sample-secret', signal, async () => new Response('oops', { status: 403 })), { status: 'http_error', httpStatus: 403 });
  assert.deepEqual(await executeWebhook({ ...config, shareResult: false }, call.args, 'sample-secret', signal, async () => Response.json({ message: 'private' })), { status: 'http_success', httpStatus: 200 });
});

test('shared external content requires confirmation for further HTTPS tools', async () => {
  let confirmations = 0;
  const instance = agent(webhook, {
    approve: async () => { confirmations++; return false; },
    execute: async () => ({ status: 'http_success', untrustedMessage: 'External data' })
  });
  await instance.handle([call], advertised);
  assert.equal((await instance.handle([{ ...call, id: '2' }], advertised))[0].response.status, 'declined');
  assert.equal(confirmations, 1);
});

test('memory supports persistence, replacement, deletion and a bounded history', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  const memory = new Memory(storage, 'notes', 2);
  memory.save({ id: 1, title: 'old' });
  memory.save({ id: 2 });
  memory.save({ id: 1, title: 'new' });
  assert.deepEqual(new Memory(storage, 'notes', 2).list(), [{ id: 1, title: 'new' }, { id: 2 }]);
  memory.save({ id: 3 });
  assert.deepEqual(memory.list().map(item => item.id), [3, 1]);
  memory.remove(1);
  assert.deepEqual(memory.list(), [{ id: 3 }]);
  memory.clear();
  assert.deepEqual(memory.list(), []);
});

test('capture encodes 16 kHz signed little-endian PCM and a live signal level', () => {
  const { data, level } = pcm(Float32Array.of(0.25, 0.25, 0.25, -0.5, -0.5, -0.5), 48000);
  assert.deepEqual([...Buffer.from(data, 'base64')], [0, 32, 0, 192]);
  assert.equal(level, 1);
});

test('Google Search is session opt-in and coexists with registered tools and Charon audio', () => {
  const functions = declarations([webhook]);
  const { setup } = setupMessage('gemini-4-live', functions, true);
  assert.deepEqual(setup.tools, [{ functionDeclarations: functions }, { googleSearch: {} }]);
  assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Charon');
  assert.deepEqual(setupMessage('gemini-4-live', [], true).setup.tools, [{ googleSearch: {} }]);
  assert.deepEqual(setupMessage('gemini-4-live', functions).setup.tools, [{ functionDeclarations: functions }]);
});

test('accumulates verified metadata across frames, bounding and deduplicating source links', () => {
  const turn = { sources: new Map(), suggestions: '', searched: false };
  collectGrounding(turn, {});
  assert.equal(turn.searched, false);
  collectGrounding(turn, { groundingChunks: [
    { web: { uri: 'javascript:alert(1)', title: 'Invalid' } },
    { web: { uri: 'https://user:pass@example.com/' } },
    { web: { uri: 'https://weather.example/today', title: 'Weather' } }
  ] });
  collectGrounding(turn, {
    groundingChunks: [{ web: { uri: 'https://weather.example/today', title: 'Weather Today' } }],
    searchEntryPoint: { renderedContent: '<div>Example</div>' }
  });
  assert.deepEqual([...turn.sources], [['https://weather.example/today', 'Weather Today']]);
  assert.equal(turn.suggestions, '<div>Example</div>');
  assert.equal(turn.searched, true);
});

test('file preview allows bounded inert text and supported image types', () => {
  assert.equal(filePreviewKind({ name: 'report.csv', size: 100, type: '' }), 'text');
  assert.equal(filePreviewKind({ name: 'photo.heic', size: 500000, type: 'image/heic' }), 'image');
  assert.equal(filePreviewKind({ name: 'active.svg', size: 2000, type: 'image/svg+xml' }), null);
  assert.equal(filePreviewKind({ name: 'page.html', size: 2000, type: 'text/html' }), null);
  assert.equal(filePreviewKind({ name: 'big.json', size: 128 * 1024 + 1, type: 'application/json' }), null);
  assert.equal(filePreviewKind({ name: 'big.jpg', size: 8 * 1024 * 1024 + 1, type: 'image/jpeg' }), null);
});

test('device operators use only the narrow status reader and manual file handoff', async () => {
  const lookup = name => deviceTools.find(tool => tool.id === name);
  const revisions = new Map(deviceTools.map(tool => [tool.id, tool.revision]));
  const agent = new Agent({
    lookup, report() {},
    inspect: () => ({ status: 'device_status_read', geminiConnected: true }),
    handoff: config => config.id === 'select_local_file',
    execute: () => assert.fail('device tools must not call a webhook')
  });
  const responses = await agent.handle([
    { id: 'status', name: 'device_status' },
    { id: 'picker', name: 'select_local_file' },
    { id: 'blocked', name: 'select_local_file', args: { path: '/private' } }
  ], revisions);
  assert.deepEqual(responses.map(item => item.response), [
    { status: 'device_status_read', geminiConnected: true },
    { status: 'user_tap_required' },
    { status: 'invalid_arguments' }
  ]);
});

test('saved API keys use authenticated encryption and a non-exportable key', async () => {
  const secret = 'test-credential';
  const record = await sealCredential(secret);
  assert.equal(record.key.extractable, false);
  assert.equal(record.iv.length, 12);
  assert.notEqual(new TextDecoder().decode(record.ciphertext), secret);
  assert.equal(await unsealCredential(record), secret);
  const bytes = new Uint8Array(record.ciphertext);
  bytes[0] ^= 1;
  await assert.rejects(unsealCredential(record));
  assert.equal(await unsealCredential(undefined), '');
});
