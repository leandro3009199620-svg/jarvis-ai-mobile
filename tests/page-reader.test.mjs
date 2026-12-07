import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Agent, declarations } from '../src/agent.mjs';
import { pageArguments, pageFromMessage, pageReaderTool, readPublicPage, searchPublicWeb, searchTool } from '../src/page-reader.mjs';

const url = 'https://example.com/opening-hours';
const input = { url, question: 'Qual é o horário?' };
const good = status => Response.json({
  candidates: [{
    finishReason: 'STOP',
    urlContextMetadata: { urlMetadata: [{ retrievedUrl: url, urlRetrievalStatus: status }] },
    content: { parts: [{ text: 'Pensamento interno', thought: true }, { text: 'Das 9h às 18h.' }] }
  }]
});

test('rejects private destinations, credentials and extra links', () => {
  assert.deepEqual(pageArguments({ ...input, url: url + '#hours' }), input);
  for (const bad of ['https://localhost', 'https://127.0.0.1/', 'http://example.com/', 'https://a:b@example.com/', url + '?access_token=x']) {
    assert.equal(pageArguments({ ...input, url: bad }), null);
  }
  assert.equal(pageArguments({ ...input, question: 'Também veja https://other.com/' }), null);
  assert.equal(pageArguments({ ...input, extra: 'x' }), null);
});

test('requests exact URL context at the Gemini API and returns only confirmed content', async () => {
  const signal = new AbortController().signal;
  const result = await readPublicPage(input, 'test-key', signal, async (target, options) => {
    assert.equal(new URL(target).hostname, 'generativelanguage.googleapis.com');
    assert.equal(options.headers['x-goog-api-key'], 'test-key');
    assert.equal(options.signal, signal);
    assert.equal(options.redirect, 'error');
    const body = JSON.parse(options.body);
    assert.deepEqual(body.tools, [{ urlContext: {} }]);
    assert.deepEqual(JSON.parse(body.contents[0].parts[0].text), input);
    return good('URL_RETRIEVAL_STATUS_SUCCESS');
  });
  assert.deepEqual(result, { status: 'page_read', source: url, untrustedMessage: 'Das 9h às 18h.' });
});

test('fails closed for provider errors, missing retrieval and paywalls', async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await readPublicPage(input, 'test-key', signal, async () => good('URL_RETRIEVAL_STATUS_PAYWALL')), { status: 'page_paywall' });
  assert.deepEqual(await readPublicPage(input, 'test-key', signal, async () => Response.json({ candidates: [{ content: { parts: [{ text: 'Unverified' }] } }] })), { status: 'page_unreadable' });
  assert.deepEqual(await readPublicPage(input, 'test-key', signal, async () => new Response('', { status: 429 })), { status: 'page_quota', diagnostic: 'HTTP 429 · O serviço recusou a solicitação por limite de uso.' });
});

test('page reader is a confirmed tool and refuses superseded permissions', async () => {
  assert.deepEqual(declarations([pageReaderTool])[0].parameters.required, ['url', 'question']);
  const config = new Map([[pageReaderTool.id, pageReaderTool.revision]]);
  let accepted = false;
  const agent = new Agent({
    lookup: () => pageReaderTool,
    approve: async () => accepted,
    readPage: async args => ({ status: 'verified_fixture', received: args }),
    report() {}
  });
  const call = { id: '1', name: pageReaderTool.id, args: input };
  assert.deepEqual((await agent.handle([call], config))[0].response, { status: 'declined' });
  accepted = true;
  assert.deepEqual((await agent.handle([{ ...call, id: '2' }], config))[0].response, { status: 'verified_fixture', received: input });
});

test('routes pasted URLs to reading, including requests to open a website and Google searches', () => {
  assert.deepEqual(pageFromMessage('https://example.com/opening-hours'), {
    args: { url, question: 'O que esta página informa? Resuma as informações principais.' }
  });
  assert.deepEqual(pageFromMessage('Qual é o horário? ' + url), { args: input });
  assert.ok(pageFromMessage('JARVIS, abra ' + url).args);
  assert.ok(pageFromMessage('Abra ' + url, { force: true }).args);
  assert.ok(pageFromMessage('Abra ' + url + ' e me diga o horário').args);
  assert.deepEqual(pageFromMessage('https://google.com/search?q=hor%C3%A1rio'), { search: 'horário' });
  assert.equal(pageFromMessage('google.com').args.url, 'https://www.google.com/');
  assert.equal(pageFromMessage('www.google.com').args.url, 'https://www.google.com/');
  assert.equal(pageFromMessage('https://google.com/').args.url, 'https://www.google.com/');
  assert.ok(pageFromMessage('http://example.com/').error);
  assert.ok(pageFromMessage(url + ' https://example.com/other').error);
});

test('Google Search returns an answer and real grounding without falling back to a URL', async () => {
  const signal = new AbortController().signal;
  const result = await searchPublicWeb({ query: 'Clima hoje' }, 'test-key', signal, async (target, options) => {
    assert.equal(new URL(target).hostname, 'generativelanguage.googleapis.com');
    assert.deepEqual(JSON.parse(options.body).tools, [{ googleSearch: {} }]);
    return Response.json({ candidates: [{
      groundingMetadata: { groundingChunks: [{ web: { uri: 'https://weather.example/', title: 'Clima' } }] },
      content: { parts: [{ text: 'Tempo nublado.' }] }
    }] });
  });
  assert.equal(result.status, 'web_researched');
  assert.equal(result.untrustedMessage, 'Tempo nublado.');
  assert.deepEqual([...result.grounding.sources], [['https://weather.example/', 'Clima']]);
  assert.deepEqual(await searchPublicWeb({ query: 'Clima' }, 'test-key', signal, async () =>
    Response.json({ candidates: [{ content: { parts: [{ text: 'Sem verificação.' }] } }] })
  ), { status: 'search_unverified' });
});

test('legacy voice search and Google result URLs never request a navigation handoff', async () => {
  const controller = { id: 'jarvis_controller', kind: 'controller', enabled: true, revision: 'c', commands: ['web_search', 'web_open', 'spotify_link'] };
  const seen = [];
  const agent = new Agent({
    lookup: name => name === controller.id ? controller : searchTool,
    searchWeb: async input => {
      seen.push(input.query);
      return { status: 'web_researched', untrustedMessage: 'Resposta', grounding: { hidden: 'ui-only' } };
    },
    approve: async selected => selected.kind === 'page_reader',
    readPage: async args => ({ status: 'page_read', source: args.url, untrustedMessage: 'Conteúdo' }),
    handoff: (_, input) => {
      assert.equal(input.comando, 'spotify_link');
      return true;
    },
    report: () => {}
  });
  const advertised = new Map([[controller.id, controller.revision], [searchTool.id, searchTool.revision]]);
  const calls = [
    { id: '1', name: controller.id, args: { comando: 'web_search', valor: 'Google' } },
    { id: '2', name: controller.id, args: { comando: 'web_open', valor: 'https://www.google.com/search?q=Clima' } },
    { id: '3', name: searchTool.id, args: { query: 'Notícias' } },
    { id: '4', name: controller.id, args: { comando: 'web_open', valor: 'https://google.com/' } },
    { id: '5', name: controller.id, args: { comando: 'spotify_link' } }
  ];
  const results = await agent.handle(calls, advertised);
  assert.deepEqual(seen, ['Google', 'Clima', 'Notícias']);
  for (const result of results.slice(0, 3)) assert.deepEqual(result.response, { status: 'web_researched', untrustedMessage: 'Resposta' });
  assert.deepEqual(results[3].response, { status: 'page_read', source: 'https://www.google.com/', untrustedMessage: 'Conteúdo' });
  assert.equal(results[4].response.status, 'user_tap_required');
});

test('separates exhausted search quota from page-reading quota', async () => {
  const signal = new AbortController().signal;
  const limited = async () => Response.json({ error: { message: 'Quota exceeded' } }, { status: 429 });
  assert.deepEqual(await readPublicPage(input, 'test-key', signal, limited), { status: 'page_quota', diagnostic: 'HTTP 429 · Quota exceeded' });
  assert.deepEqual(await searchPublicWeb({ query: 'Google' }, 'test-key', signal, limited), { status: 'search_quota', diagnostic: 'HTTP 429 · Quota exceeded' });
});


test('reports 503 independently of quota and removes the API key', async () => {
  const unavailable = async () => Response.json({
    error: { status: 'UNAVAILABLE', message: 'Try again later, key=test-key' }
  }, { status: 503 });
  const result = await readPublicPage(input, 'test-key', new AbortController().signal, unavailable);
  assert.deepEqual(result, {
    status: 'page_unavailable', diagnostic: 'HTTP 503 UNAVAILABLE · Try again later, key=[oculto]'
  });
});
