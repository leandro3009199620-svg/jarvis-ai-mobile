import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDeepSeekChat } from '../src/deepseek.mjs';

const signal = () => new AbortController().signal;

test('sends only the selected model and recent text context to DeepSeek', async () => {
  const requests = [];
  const client = createDeepSeekChat('key-for-test', 'deepseek-v4-flash', async (url, init) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(init.headers.Authorization, 'Bearer key-for-test');
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.ok(!init.body.includes('key-for-test'));
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'deepseek-v4-flash');
    assert.equal(body.tools, undefined);
    requests.push(body);
    return Response.json({ choices: [{ message: { content: 'Resposta key-for-test' } }] });
  });
  await client.test(signal());
  assert.equal(requests[0].messages.length, 1);
  for (let i = 1; i <= 8; i++) assert.equal(await client.reply('Mensagem ' + i, signal()), 'Resposta [oculto]');
  assert.equal(requests[1].messages.length, 2);
  assert.equal(requests.at(-1).messages.length, 14);
  assert.deepEqual(requests.at(-1).messages.slice(1, 3), [
    { role: 'user', content: 'Mensagem 2' },
    { role: 'assistant', content: 'Resposta [oculto]' }
  ]);
  await assert.rejects(client.reply('minha chave é key-for-test', signal()), /Remova a chave/);
});

test('distinguishes insufficient balance and rate limits without exposing the provider body', async () => {
  for (const status of [401, 402, 429, 503]) {
    const client = createDeepSeekChat('private-token', 'deepseek-v4-pro',
      async () => new Response('private-token', { status }));
    await assert.rejects(client.reply('Olá', signal()), { message: new RegExp('^HTTP ' + status + ' · (?!.*private-token)') });
  }
});

test('aborts a pending reply when the text session closes', async () => {
  const controller = new AbortController();
  const client = createDeepSeekChat('private-token', 'deepseek-v4-flash', (_, { signal }) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))));
  const pending = client.reply('Olá', controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});

test('converts declarations and returns authorized tool results without offering tools for the follow-up', async () => {
  const bodies = [];
  const expected = [{ id: 'call_1', name: 'device_status', args: {} }];
  const client = createDeepSeekChat('private-token', 'deepseek-v4-flash', async (_, options) => {
    const body = JSON.parse(options.body);
    bodies.push(body);
    return Response.json({ choices: [{ message: bodies.length === 1 ? {
      tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'device_status', arguments: '{}' } }]
    } : { content: 'Status consultado.' } }] });
  }, {
    functions: [{ name: 'device_status', parameters: { type: 'OBJECT', properties: {} } }],
    execute: async calls => {
      assert.deepEqual(calls, expected);
      return [{ id: 'call_1', response: { status: 'device_status_read' } }];
    }
  });
  assert.equal(await client.reply('Como está o aparelho?', signal()), 'Status consultado.');
  assert.deepEqual(bodies[0].tools[0], {
    type: 'function', function: { name: 'device_status', parameters: { type: 'object', properties: {} } }
  });
  assert.equal(bodies[1].tools, undefined);
  assert.deepEqual(bodies[1].messages.at(-1), {
    role: 'tool', tool_call_id: 'call_1', content: '{"status":"device_status_read"}'
  });
});
