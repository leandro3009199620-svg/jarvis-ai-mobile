import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Agent, declarations } from '../src/agent.mjs';
import { batteryReceipt, commands, controllerArgs, controllerId, controllerURL } from '../src/controller.mjs';

const config = {
  id: controllerId, kind: 'controller', enabled: true, revision: 'v1', commands: Object.keys(commands)
};
const receipt = '05f1a902-5e43-451d-9127-3057ca9baad5';
const page = 'https://example.github.io/jarvis-ai-mobile/';

test('declares exactly one tool with only the selected commands', () => {
  const active = { ...config, commands: ['battery', 'message'] };
  const [tool] = declarations([active]);
  assert.equal(tool.name, 'jarvis_controller');
  assert.deepEqual(tool.parameters.properties.comando.enum, ['battery', 'message']);
  assert.deepEqual(declarations([{ ...active, enabled: false }]), []);
  assert.equal(controllerArgs(active, { comando: 'wifi', valor: 'on' }), null);
});

test('validates typed fields and rejects unexpected parameters and actions', () => {
  const message = { comando: 'message', valor: '+5511987654321', texto: 'Olá, João! & ?' };
  assert.deepEqual(controllerArgs(config, message), message);
  for (const args of [
    { comando: 'message', valor: 'javascript:alert(1)', texto: 'x' },
    { comando: 'call', valor: '+55 (11) 987654321' },
    { comando: 'message', valor: '+5511987654321', texto: 'a'.repeat(401) },
    { comando: 'health_steps', valor: 'export' },
    { comando: 'apple_maps', valor: '' },
    { comando: 'google_maps', valor: 'A\nB' },
    { comando: 'wifi', valor: 'toggle' },
    { comando: 'volume', valor: '101' },
    { comando: 'brightness', valor: 10 },
    { comando: 'battery', x_success: 'https://evil.example/' },
    { comando: 'constructor' },
    Object.create({ comando: 'battery' })
  ]) assert.equal(controllerArgs(config, args), null);
  assert.deepEqual(controllerArgs(config, { comando: 'brightness', valor: '0' }), { comando: 'brightness', valor: '0' });
});

test('encodes dynamic text and fixes the callbacks to the app origin and scope', () => {
  const text = 'São Paulo & destination=evil # café';
  const url = new URL(controllerURL({ comando: 'google_maps', valor: text }));
  assert.equal(url.protocol, 'shortcuts:');
  assert.equal(url.hostname, 'run-shortcut');
  assert.equal(url.searchParams.get('name'), 'JARVIS Controller');
  assert.equal(url.searchParams.get('input'), 'text');
  assert.deepEqual(JSON.parse(url.searchParams.get('text')), { versao: 1, comando: 'google_maps', valor: text });
  assert.equal(url.searchParams.has('x-success'), false);

  const battery = new URL(controllerURL({ comando: 'battery' }, receipt, page));
  assert.equal(battery.hostname, 'x-callback-url');
  for (const [key, outcome] of [['x-success', 'success'], ['x-cancel', 'cancel'], ['x-error', 'error']]) {
    const callback = new URL(battery.searchParams.get(key));
    assert.equal(callback.origin, 'https://example.github.io');
    assert.equal(callback.pathname, '/jarvis-ai-mobile/index.html');
    assert.equal(callback.searchParams.get('jarvis_receipt'), receipt);
    assert.equal(callback.searchParams.get('outcome'), outcome);
  }
});

test('matches a live receipt and accepts only bounded numeric results', () => {
  const pending = { id: receipt, expires: 1000 };
  const query = 'jarvis_receipt=' + receipt + '&outcome=';
  assert.deepEqual(batteryReceipt(query + 'success&result=0', pending, 999), { status: 'success', battery: 0 });
  assert.deepEqual(batteryReceipt(query + 'cancel', pending, 999), { status: 'cancel' });
  assert.deepEqual(batteryReceipt(query + 'error&errorMessage=secret', pending, 999), { status: 'error' });
  assert.deepEqual(batteryReceipt(query + 'success&result=%3Csvg%3E', pending, 999), { status: 'invalid_result' });
  assert.equal(batteryReceipt(query + 'success&result=99', pending, 1000), null);
  assert.equal(batteryReceipt(query + 'success&result=99', null, 500), null);
  assert.equal(batteryReceipt('jarvis_receipt=other&outcome=success&result=99', pending, 500), null);
});

test('agent prepares a manual handoff and rejects revoked permissions', async () => {
  let current = config;
  const tool = new Agent({
    lookup: () => current,
    handoff: (selected, args) => {
      assert.equal(selected, config);
      assert.deepEqual(args, { comando: 'wifi', valor: 'off' });
      return true;
    },
    report: () => {},
    execute: () => assert.fail('Controller must not send a webhook')
  });
  const advertised = new Map([[controllerId, 'v1']]);
  const call = { id: 'a', name: controllerId, args: { comando: 'wifi', valor: 'off' } };
  assert.deepEqual(await tool.handle([call], advertised), [
    { id: 'a', name: controllerId, response: { status: 'user_tap_required' } }
  ]);
  current = { ...config, revision: 'v2', commands: ['battery'] };
  assert.equal((await tool.handle([{ ...call, id: 'b' }], advertised))[0].response.status, 'not_authorized');
});

test('browser tools validate HTTPS addresses and preserve search text', () => {
  assert.deepEqual(controllerArgs(config, { comando: 'safari' }), { comando: 'safari' });
  const search = { comando: 'web_search', valor: 'previsão em São Paulo & região' };
  assert.deepEqual(controllerArgs(config, search), search);
  assert.deepEqual(JSON.parse(new URL(controllerURL(search)).searchParams.get('text')), { versao: 1, ...search });
  assert.deepEqual(controllerArgs(config, { comando: 'web_open', valor: 'https://www.apple.com/br' }), {
    comando: 'web_open', valor: 'https://www.apple.com/br'
  });
  for (const valor of [
    'javascript:alert(1)', 'http://example.com', 'https://user:secret@example.com', 'https://www.apple.com@evil.com',
    'https://127.0.0.1', 'https://router.local/', 'https://example.com:9000/', 'https://example.com\\evil',
    'https://exam\nple.com'
  ]) assert.equal(controllerArgs(config, { comando: 'web_open', valor }), null);
  assert.equal(controllerArgs(config, { comando: 'web_search', valor: 'x\ny' }), null);
});
