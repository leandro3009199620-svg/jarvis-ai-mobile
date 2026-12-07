import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Agent, declarations, validateConnector } from '../src/agent.mjs';
import { batteryReceipt, browserTarget, commands, controllerArgs, controllerId, controllerURL } from '../src/controller.mjs';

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

test('direct app links use fixed providers and encode destinations', () => {
  assert.equal(browserTarget(controllerArgs(config, { comando: 'whatsapp_chat', valor: '+5511987654321' })), 'https://wa.me/5511987654321');
  assert.equal(controllerArgs(config, { comando: 'whatsapp_chat', valor: '+5511987654321', texto: 'send this' }), null);
  assert.equal(browserTarget({ comando: 'spotify_link' }), 'https://open.spotify.com/');
  assert.equal(browserTarget({ comando: 'music_link' }), 'https://music.apple.com/');
  const destination = 'Praça da Sé & api=0';
  for (const [command, host] of [['apple_maps_link', 'maps.apple.com'], ['google_maps_link', 'www.google.com']]) {
    const url = new URL(browserTarget(controllerArgs(config, { comando: command, valor: destination })));
    assert.equal(url.hostname, host);
    assert.equal(url.searchParams.get('destination'), destination);
    assert.notEqual(url.searchParams.get('api'), '0');
  }
});

test('a custom app link never accepts a replacement URL from the model', async () => {
  const approved = validateConnector({ id: 'my_playlist', kind: 'app_link', enabled: true, revision: 'v1', description: 'Abrir playlist Spotify', target: 'https://open.spotify.com/playlist/example' });
  assert.throws(() => validateConnector({ ...approved, target: 'shortcuts://run-shortcut?name=test' }));
  assert.throws(() => validateConnector({ ...approved, target: 'https://user:pass@example.com' }));
  let launches = 0;
  const agent = new Agent({
    lookup: () => approved, report: () => {},
    handoff: selected => { assert.equal(selected.target, approved.target); launches++; return true; },
    execute: () => assert.fail('App links are a user handoff')
  });
  const revisions = new Map([[approved.id, 'v1']]);
  const call = { name: approved.id, id: 'invalid', args: { url: 'https://unapproved.example' } };
  assert.equal((await agent.handle([call], revisions))[0].response.status, 'invalid_arguments');
  assert.equal((await agent.handle([{ ...call, id: 'valid', args: {} }], revisions))[0].response.status, 'user_tap_required');
  assert.equal(launches, 1);
});

test('Apple Shortcuts receives percent-encoded spaces and preserves literal plus signs', () => {
  const input = { comando: 'notes', texto: 'C++ e iPhone' };
  for (const receiptId of [null, receipt]) {
    const raw = controllerURL(input, receiptId, page);
    assert.match(raw, /name=JARVIS%20Controller(?:&|$)/);
    assert.doesNotMatch(raw, /JARVIS\+Controller/);
    const parameters = Object.fromEntries(new URL(raw).search.slice(1).split('&').map(pair => pair.split('=').map(decodeURIComponent)));
    assert.equal(parameters.name, 'JARVIS Controller');
    assert.equal(JSON.parse(parameters.text).texto, input.texto);
  }
});
