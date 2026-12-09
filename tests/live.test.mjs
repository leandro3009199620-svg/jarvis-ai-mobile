import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { SilenceGate } from '../src/audio.mjs';
import { liveFailure, LiveTransport, retryDelay, SocketSlot } from '../src/live-transport.mjs';
import { liveURL, setupMessage } from '../src/protocol.mjs';

const tick = () => delay(0);

function fixture(t, options = {}) {
  const sockets = [];
  const events = [];
  const logs = [];
  const slot = new SocketSlot(url => {
    assert.ok(sockets.every(socket => socket.readyState === 3));
    const socket = {
      readyState: 0, url, frames: [],
      open() { this.readyState = 1; this.onopen?.(); },
      send(raw) { this.frames.push(JSON.parse(raw)); },
      receive(message) { this.onmessage?.({ data: JSON.stringify(message) }); },
      close() { this.readyState = 2; },
      finish(code = 1000, reason = '') { this.readyState = 3; this.onclose?.({ code, reason }); }
    };
    sockets.push(socket);
    return socket;
  });
  const transport = new LiveTransport({
    slot, getCredential: () => 'test+secret', mode: 'key', model: 'gemini-4-live',
    functions: [], handshakeMs: 5000, random: () => 0, log: line => logs.push(line),
    onReady: resumed => events.push(resumed ? 'resumed' : 'ready'),
    onMessage: () => {}, onRetry: () => events.push('retry'), onStop: failure => events.push(failure),
    ...options
  });
  t.after(() => transport.stop());
  return { sockets, slot, events, logs, transport };
}

test('distinguishes confirmed limits, server failures and policy closes', () => {
  assert.equal(liveFailure({ code: 429 }).quota, true);
  assert.equal(liveFailure({ code: 1008, reason: 'Quota exceeded.' }).quota, true);
  const policy = liveFailure({ code: 1008, reason: 'Model not found for API version' });
  assert.equal(policy.quota, false);
  assert.equal(policy.transient, false);
  assert.match(policy.label, /WS 1008 · Model not found/);
  assert.equal(liveFailure({ code: 1011 }).transient, true);
  assert.equal(liveFailure({ code: 503, status: 'UNAVAILABLE' }).quota, false);
  assert.equal(liveFailure({ code: 503 }).transient, true);
  assert.deepEqual([0, 1, 2, 3].map(i => retryDelay(i, false, () => 0)), [1000, 2000, 4000, 8000]);
  assert.deepEqual([0, 1, 2, 3].map(i => retryDelay(i, true, () => 0)), [5000, 10000, 20000, 30000]);
});

test('recognizes the provider key rejection without assuming every 1007 is authentication or quota', () => {
  const reason = 'API key not valid. Please pass a valid API key. hidden-key';
  const rejected = liveFailure({ code: 1007, reason }, ['hidden-key']);
  assert.equal(rejected.invalidKey, true);
  assert.equal(rejected.quota, false);
  assert.equal(rejected.transient, false);
  assert.match(rejected.label, /^WS 1007 .*\[oculto\]/);
  assert.equal(liveFailure({ code: 1007 }).invalidKey, false);
});

test('uses the standard and constrained Live endpoints and retains Charon on model changes', () => {
  const standard = new URL(liveURL('a+b', 'key'));
  const constrained = new URL(liveURL('auth_tokens/a+b', 'token'));
  assert.equal(standard.protocol, 'wss:');
  assert.equal(standard.hostname, 'generativelanguage.googleapis.com');
  assert.match(standard.pathname, /\.v1beta\.GenerativeService\.BidiGenerateContent$/);
  assert.match(constrained.pathname, /\.v1alpha\.GenerativeService\.BidiGenerateContentConstrained$/);
  assert.equal(standard.searchParams.get('key'), 'a+b');
  assert.equal(constrained.searchParams.get('access_token'), 'auth_tokens/a+b');
  const declarations = [{ name: 'demo', parameters: { type: 'OBJECT', properties: { name: { type: 'STRING' } } } }];
  for (const model of ['gemini-4-live', 'gemini-3.8-live', 'gemini-3.1-flash-live-preview']) {
    const { setup } = setupMessage(model, declarations, true, { resumption: true, resumeHandle: 'handle' });
    assert.equal(setup.model, 'models/' + model);
    assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Charon');
    assert.deepEqual(setup.tools, [{ functionDeclarations: declarations }, { googleSearch: {} }]);
    assert.deepEqual(setup.sessionResumption, { handle: 'handle' });
  }
});

test('waits for the previous socket to close and cancels a queued start', async t => {
  const { slot, sockets, transport } = fixture(t);
  transport.start();
  transport.start();
  await tick();
  assert.equal(sockets.length, 1);
  const first = sockets[0];
  transport.stop();
  assert.equal(first.readyState, 2);
  assert.equal(first.onmessage, null);
  let active = true;
  const waiting = slot.open('wss://example.test/', () => active);
  await delay(60);
  assert.equal(sockets.length, 1);
  active = false;
  first.finish();
  assert.equal(await waiting, null);
  assert.equal(sockets.length, 1);
});

test('rotates on GoAway and sends a valid in-memory resume handle on the replacement socket', async t => {
  const { sockets, events, transport } = fixture(t);
  transport.start();
  await tick();
  const first = sockets[0];
  first.open();
  assert.deepEqual(first.frames[0].setup.sessionResumption, {});
  first.receive({ setupComplete: {} });
  first.receive({ sessionResumptionUpdate: { resumable: true, newHandle: 'resume-private' } });
  first.receive({ goAway: { timeLeft: '0.5s' } });
  await delay(30);
  assert.equal(first.readyState, 2);
  assert.equal(sockets.length, 1);
  first.finish();
  await delay(1050);
  const second = sockets[1];
  second.open();
  assert.deepEqual(second.frames[0].setup.sessionResumption, { handle: 'resume-private' });
  second.receive({ setupComplete: {} });
  await tick();
  assert.deepEqual(events, ['ready', 'retry', 'resumed']);
});

test('invalidates an unsafe handle and never retries a one-use token as a new session', async t => {
  const { sockets, events, logs, transport } = fixture(t, { mode: 'token' });
  transport.start();
  await tick();
  const first = sockets[0];
  first.open();
  first.receive({ setupComplete: {} });
  first.receive({ sessionResumptionUpdate: { resumable: true, newHandle: 'resume-private' } });
  first.receive({ sessionResumptionUpdate: { resumable: false } });
  first.receive({ error: { code: 503, status: 'UNAVAILABLE', message: 'Unavailable for test%2Bsecret' } });
  await tick();
  assert.equal(first.readyState, 2);
  first.finish();
  assert.deepEqual(events.map(event => event.code ?? event), ['ready', 503]);
  assert.match(logs.join('\n'), /API 503 UNAVAILABLE · Unavailable for \[oculto\]/);
  assert.doesNotMatch(logs.join('\n'), /test%2Bsecret|Nova tentativa/);
});

test('reports a policy close without retry and cancels a scheduled internal-error retry', async t => {
  const { sockets, events, transport } = fixture(t);
  transport.start();
  await tick();
  sockets[0].finish(1008, 'Invalid setup');
  assert.equal(events[0].code, 1008);
  transport.start();
  await tick();
  sockets[1].finish(1011, 'Internal error');
  assert.equal(events[1], 'retry');
  transport.stop();
  await delay(1050);
  assert.equal(sockets.length, 2);
});

test('withholds idle PCM and flushes speech with one end marker per pause', () => {
  const sent = [];
  const gate = new SilenceGate(data => sent.push(data), { leadMs: 150, tailMs: 200 });
  const quiet = data => gate.push({ data, level: 0 }, 100);
  const speak = data => gate.push({ data, level: 0.3 }, 100);
  for (let frame = 0; frame < 20; frame++) quiet(frame);
  assert.deepEqual(sent, []);
  speak('phrase');
  quiet('tail 1');
  quiet('tail 2');
  quiet('idle');
  quiet('lead');
  speak('next');
  assert.deepEqual(sent, [19, 'phrase', 'tail 1', 'tail 2', null, 'lead', 'next']);
  gate.reset();
  quiet('after reconnect');
  assert.equal(sent.at(-1), 'next');
});

test('uses a fresh 3.8 Live session after explicit model denial, preserving Charon', async t => {
  const { sockets, transport, logs } = fixture(t);
  transport.start();
  await tick();
  const first = sockets[0];
  first.open();
  first.receive({ setupComplete: {} });
  first.receive({ sessionResumptionUpdate: { resumable: true, newHandle: 'private-context' } });
  await tick();
  first.finish(1008, 'Model gemini-4-live is not found for API version v1beta');
  assert.equal(transport.model, 'gemini-3.8-live');
  assert.match(logs.join('\n'), /gemini-4-live → gemini-3.8-live/);
  assert.equal(sockets.length, 1);
  await delay(1050);
  const second = sockets[1];
  second.open();
  assert.equal(second.frames[0].setup.model, 'models/gemini-3.8-live');
  assert.deepEqual(second.frames[0].setup.sessionResumption, {});
  assert.equal(second.frames[0].setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Charon');
  second.finish(1008, 'Model gemini-3.8-live is not found for API version v1beta');
  assert.equal(transport.running, false);
});

test('falls back on confirmed quota only for regular key sessions on the default model', t => {
  const quota = liveFailure({ code: 429 });
  const ordinary = fixture(t);
  ordinary.transport.fail(quota);
  assert.equal(ordinary.transport.model, 'gemini-3.8-live');
  for (const options of [{ mode: 'token' }, { diagnostic: true }, { model: 'gemini-custom-live' }]) {
    const { transport } = fixture(t, options);
    transport.fail(quota);
    assert.equal(transport.model, options.model ?? 'gemini-4-live');
  }
  for (const error of [{ code: 1006 }, { code: 503 }, { code: 1008, reason: 'Project permission denied' },
    { code: 1007, reason: 'API key not valid' }]) {
    const { transport } = fixture(t);
    transport.fail(liveFailure(error));
    assert.equal(transport.model, 'gemini-4-live');
  }
});
