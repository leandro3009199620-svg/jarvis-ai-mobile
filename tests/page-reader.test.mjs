import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Agent, declarations } from '../src/agent.mjs';
import { pageArguments, pageReaderTool, readPublicPage } from '../src/page-reader.mjs';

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
  assert.deepEqual(await readPublicPage(input, 'test-key', signal, async () => new Response('', { status: 429 })), { status: 'page_quota' });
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
