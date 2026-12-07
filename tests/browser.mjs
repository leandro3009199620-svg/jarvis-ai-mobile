import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer as createHTTP } from 'node:http';
import { createServer as createHTTPS } from 'node:https';
import { tmpdir } from 'node:os';
import { resolve, extname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = new URL('../', import.meta.url);
const temp = await mkdtemp(resolve(tmpdir(), 'jarvis-browser-'));
const mime = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json' };
const route = '/jarvis-ai-mobile/';
let serveUpdatedWorker = false;
const site = createHTTP(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const file = path === route ? 'index.html' : path.slice(route.length);
  if (!path.startsWith(route)) return response.writeHead(404).end();
  try {
    const content = await readFile(new URL(file, root));
    const body = serveUpdatedWorker && file === 'sw.js'
      ? Buffer.concat([content, Buffer.from('\n// Simulate a new worker build.\n')])
      : content;
    response.writeHead(200, { 'Content-Type': mime[extname(file)] }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
let browser, api, socket;
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

async function until(operation) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await operation();
    if (result) return result;
    await delay(100);
  }
  throw new Error('Timed out waiting for browser state');
}

try {
  const origin = 'http://127.0.0.1:' + await listen(site);
  const key = resolve(temp, 'key.pem');
  const cert = resolve(temp, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  const requests = [];
  api = createHTTPS({ key: await readFile(key), cert: await readFile(cert) }, async (request, response) => {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Webhook-Auth');
    if (request.method === 'OPTIONS') return response.writeHead(204).end();
    let body = '';
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method, auth: request.headers['x-webhook-auth'], body: JSON.parse(body) });
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message: 'Automação concluída', other: 'private' }));
  });
  const target = 'https://127.0.0.1:' + await listen(api) + '/hook';
  browser = spawn(process.env.CHROMIUM || 'chromium', [
    '--headless', '--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server',
    '--ignore-certificate-errors', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required', '--remote-debugging-port=0', '--user-data-dir=' + temp, 'about:blank'
  ], { stdio: 'ignore' });
  const port = await until(async () => (await readFile(resolve(temp, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0]);
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  socket = new WebSocket(pages[0].webSocketDebuggerUrl);
  await once(socket, 'open');
  const calls = new Map();
  let id = 0;
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    calls.get(message.id)?.(message);
    calls.delete(message.id);
  });
  function cdp(method, params = {}) {
    return new Promise((resolve, reject) => {
      const requestId = ++id;
      calls.set(requestId, result => result.error ? reject(new Error(result.error.message)) : resolve(result.result));
      socket.send(JSON.stringify({ id: requestId, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || expression);
    return result.result.value;
  }

  await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    const fetchReal = window.fetch.bind(window);
    window.deepSeekRequests = [];
    window.Spoken = [];
    window.SpeechRecognition = class {
      start() {
        this.onstart();
        this.onresult({ resultIndex: 0, results: [[{ transcript: 'Consulte o aparelho' }]] });
        this.onend();
      }
    };
    Object.defineProperty(window, 'speechSynthesis', { value: {
      cancel() {},
      speak(utterance) { window.Spoken.push(utterance.text); utterance.onstart(); utterance.onend(); }
    } });
    window.fetch = (url, options) => {
      if (url !== 'https://api.deepseek.com/chat/completions') return fetchReal(url, options);
      const body = JSON.parse(options.body);
      deepSeekRequests.push(body);
      if (options.headers.Authorization !== 'Bearer deepseek-test-key') return Promise.resolve(new Response('', { status: 401 }));
      const prompt = body.messages.at(-1);
      const message = prompt.role === 'tool' ? { content: 'Estado consultado pelo DeepSeek.' } :
        prompt.content === 'Consulte o aparelho' ? { tool_calls: [{
          id: 'device-call', type: 'function', function: { name: 'device_status', arguments: '{}' }
        }] } : { content: 'Resposta pelo DeepSeek.' };
      return Promise.resolve(Response.json({ choices: [{ message }] }));
    };
    window.framesSent = [];
    window.WebSocket = class {
      static OPEN = 1;
      readyState = 1;
      bufferedAmount = 0;
      constructor(url) {
        window.socketURL = url;
        window.live = this;
        setTimeout(() => this.onopen?.(), 0);
      }
      send(raw) {
        const message = JSON.parse(raw);
        if (message.realtimeInput?.audio) return;
        framesSent.push(message);
        if (message.setup) queueMicrotask(() => this.receive({ setupComplete: {} }));
      }
      receive(message) { this.onmessage({ data: JSON.stringify(message) }); }
      close() { this.readyState = 3; }
    };
  ` });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 440, height: 956, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: origin + route });
  await until(() => evaluate("document.querySelector('#logs')?.textContent.includes('Interface carregada')"));
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  assert.equal(await evaluate("document.querySelectorAll('#workspace > .panel').length"), 8);
  const mobilePanels = await evaluate(`['#activity-window', '#device-window'].map(selector => {
    const box = document.querySelector(selector).getBoundingClientRect();
    return { left: box.left, top: box.top };
  })`);
  assert.equal(mobilePanels[0].top, mobilePanels[1].top);
  assert.ok(mobilePanels[0].left < mobilePanels[1].left);
  await evaluate(`
    document.querySelector('#msg').value = 'rascunho';
    document.querySelector('#chat-window [data-collapse]').click();
  `);
  assert.equal(await evaluate("document.querySelector('#chat-content').hidden"), true);
  await evaluate("document.querySelector('.workspace-header a[href=\"#chat-window\"]').click()");
  assert.equal(await evaluate("document.querySelector('#chat-content').hidden"), false);
  assert.equal(await evaluate("document.querySelector('#msg').value"), 'rascunho');
  await evaluate(`
    document.querySelector('#msg').value = '';
    document.querySelector('#chat-window [data-expand]').click();
  `);
  assert.equal(await evaluate("document.querySelector('#chat-window').classList.contains('is-expanded')"), true);
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
  assert.equal(await evaluate("document.querySelector('#workspace').classList.contains('has-expanded')"), false);

  assert.equal(await evaluate("document.querySelector('#settings').getClientRects().length > 0"), true);
  assert.equal(await evaluate("document.querySelector('#deepseek-settings').getClientRects().length"), 0);
  await evaluate(`
    document.querySelector('#key').value = 'sk-example-deepseek';
    document.querySelector('#credential-save').click();
    document.querySelector('#live-diagnose').click();
  `);
  await until(() => evaluate("document.querySelector('#diagnostic-status').textContent.includes('Google AI Studio')"));
  assert.match(await evaluate("document.querySelector('#credential-status').textContent"), /não pode ser salva/);
  assert.equal(await evaluate('framesSent.length'), 0);
  await evaluate(`
    var provider = document.querySelector('#ai-provider');
    provider.value = 'deepseek';
    provider.dispatchEvent(new Event('change'));
    document.querySelector('#deepseek-key').value = 'AIza-example-gemini';
    document.querySelector('#deepseek-test').click();
    document.querySelector('#live-diagnose').click();
  `);
  assert.equal(await evaluate("document.querySelector('#settings').getClientRects().length"), 0);
  assert.equal(await evaluate("document.querySelector('#deepseek-settings').getClientRects().length > 0"), true);
  assert.match(await evaluate("document.querySelector('#deepseek-status').textContent"), /chave é do Google/);
  assert.equal(await evaluate('framesSent.length + deepSeekRequests.length'), 0);
  await evaluate(`
    document.querySelector('#deepseek-key').value = 'deepseek-test-key';
    document.querySelector('#deepseek-test').click();
  `);
  await until(() => evaluate("document.querySelector('#deepseek-status').textContent.includes('Conexão confirmada')"));
  await evaluate(`
    document.querySelector('#start').click();
    document.querySelector('#msg').value = 'Olá, Jarvis';
    document.querySelector('#send').click();
  `);
  await until(() => evaluate("document.querySelector('#dialog').textContent.includes('Resposta pelo DeepSeek.')"));
  assert.equal(await evaluate('deepSeekRequests[1].messages.at(-1).content'), 'Olá, Jarvis');
  assert.equal(await evaluate('deepSeekRequests[1].model'), 'deepseek-v4-flash');
  assert.equal(await evaluate('framesSent.length'), 0);
  assert.equal(await evaluate("document.querySelector('#read-link').disabled"), true);
  await evaluate("document.querySelector('#deepseek-talk').click()");
  await until(() => evaluate("window.Spoken.includes('Estado consultado pelo DeepSeek.')"));
  assert.equal(await evaluate("JSON.parse(deepSeekRequests.at(-1).messages.at(-1).content).status"), 'device_status_read');
  await evaluate(`
    var provider = document.querySelector('#ai-provider');
    provider.value = 'gemini';
    provider.dispatchEvent(new Event('change'));
  `);
  assert.equal(await evaluate("document.querySelector('#deepseek-key').value"), '');
  assert.equal(await evaluate("document.querySelector('#settings').getClientRects().length > 0"), true);
  assert.equal(await evaluate("document.querySelector('#deepseek-settings').getClientRects().length"), 0);
  assert.equal(await evaluate("document.querySelector('#start').disabled"), false);

  const configure = values => evaluate(`(() => {
    const form = document.querySelector('#connector-form');
    for (const [name, value] of Object.entries(${JSON.stringify(values)})) {
      const input = form.elements.namedItem(name);
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
    }
    form.requestSubmit();
    document.querySelector('#connector-list article:last-child .panel-controls button:nth-child(2)').click();
  })()`);
  await configure({ kind: 'shortcut', toolId: 'agenda', description: 'Abrir agenda', target: 'Minha Agenda' });
  await configure({
    kind: 'webhook', toolId: 'webhook', description: 'Executar automação', target, method: 'POST',
    authHeader: 'X-Webhook-Auth', secret: 'test-header-value', parameters: 'dia', shareResult: true
  });
  await configure({ kind: 'app_link', toolId: 'playlist', description: 'Abrir playlist', target: 'https://open.spotify.com/playlist/example' });
  await evaluate(`
    document.querySelector('#controller-enabled').click();
    const commands = [...document.querySelectorAll('#controller-commands label')];
    for (const label of commands.filter(label => /Bateria|Lanterna|Pesquisa na web|Mostrar página HTTPS|Spotify · link direto/.test(label.textContent))) label.querySelector('input').click();
  `);
  await until(() => evaluate("!document.querySelector('#credential-save').disabled"));
  await evaluate(`
    document.querySelector('#key').value = 'test-gemini-value';
    document.querySelector('#credential-save').click();
  `);
  await until(() => evaluate("document.querySelector('#credential-status').textContent.includes('Chave salva nesta instalação')"));
  assert.equal(await evaluate("document.querySelector('#key').value"), '');
  assert.equal(await evaluate("JSON.stringify(localStorage).includes('test-gemini-value')"), false);
  await evaluate(`
    document.querySelector('#model-choice').value = 'gemini-3.8-live';
    document.querySelector('#live-diagnose').click();
  `);
  await until(() => evaluate("document.querySelector('#diagnostic-status').textContent.includes('Setup confirmado')"));
  assert.equal(await evaluate("framesSent.length === 1 && live.readyState === 3"), true);
  assert.equal(await evaluate('framesSent[0].setup.model'), 'models/gemini-3.8-live');
  assert.equal(await evaluate('framesSent[0].setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName'), 'Charon');
  assert.equal(await evaluate("document.querySelector('#status').textContent"), 'STANDBY');
  await evaluate(`
    framesSent.length = 0;
    document.querySelector('#model-choice').value = 'gemini-4-live';
    document.querySelector('#web-search').checked = true;
    document.querySelector('#start').click();
  `);
  await until(() => evaluate("document.querySelector('#status').textContent === 'ESCUTANDO'"));
  assert.equal(await evaluate("new URL(window.socketURL).searchParams.get('key')"), 'test-gemini-value');
  assert.deepEqual(await evaluate('framesSent[0].setup.tools[0].functionDeclarations.map(tool => tool.name)'), ['agenda', 'webhook', 'playlist', 'jarvis_controller', 'camera_local', 'read_public_page', 'search_public_web', 'device_status', 'select_local_file']);
  assert.deepEqual(await evaluate("framesSent[0].setup.tools[0].functionDeclarations.find(tool => tool.name === 'jarvis_controller').parameters.properties.comando.enum"), ['web_search', 'web_open', 'spotify_link', 'flashlight', 'battery']);

  assert.deepEqual(await evaluate('framesSent[0].setup.tools[1]'), { googleSearch: {} });
  const metadata = {
    webSearchQueries: ['weather'],
    groundingChunks: [{ web: { uri: 'https://weather.example/', title: 'Fonte do clima' } }],
    searchEntryPoint: { renderedContent:
      '<div><a href="https://www.google.com/search?q=weather" onclick="window.injected=true">Clima</a><a href="javascript:alert(1)">bad</a><script>window.injected=true</script></div>'
    }
  };
  await evaluate(`
    document.querySelector('#retain-history').checked = true;
    live.receive({ serverContent: { groundingMetadata: ${JSON.stringify(metadata)} } });
    live.receive({ serverContent: { outputTranscription: { text: 'Resposta do clima' },
      modelTurn: { parts: [{ inlineData: { data: 'AAAAAA==', mimeType: 'audio/pcm;rate=24000' } }] }, turnComplete: true } });
  `);
  await until(() => evaluate("document.querySelector('#research-sources .grounding') !== null"));
  assert.equal(await evaluate("document.querySelector('#research-sources .grounding a').href"), 'https://weather.example/');
  assert.equal(await evaluate("document.querySelector('.grounding-suggestions div').shadowRoot.querySelectorAll('a').length"), 1);
  assert.equal(await evaluate("document.querySelector('.grounding-suggestions div').shadowRoot.querySelector('a').hasAttribute('onclick')"), false);
  assert.equal(await evaluate("JSON.stringify(localStorage).includes('Resposta do clima')"), false);
  assert.equal(await evaluate("document.querySelector('#logs').textContent.includes('Streaming de áudio recebido')"), true);

  const call = (id, name, args) => evaluate(`live.receive({ toolCall: { functionCalls: [${JSON.stringify({ id, name, args })}] } })`);
  await evaluate(`
    window.cameraRequests = [];
    const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = options => {
      if (options.video) cameraRequests.push(options);
      return getMedia(options);
    };
  `);
  await call('camera-1', 'camera_local', {});
  await until(() => evaluate("document.querySelector('#actions button')?.textContent === 'Permitir e abrir câmera'"));
  assert.equal(await evaluate('cameraRequests.length'), 0);
  await evaluate("live.receive({ toolCallCancellation: { ids: ['camera-1'] } })");
  await until(() => evaluate("document.querySelector('#actions button') === null"));
  assert.equal(await evaluate('cameraRequests.length'), 0);
  await evaluate("document.querySelector('#camera-window [data-collapse]').click()");
  assert.equal(await evaluate("document.querySelector('#camera-content').hidden"), true);
  await call('camera-2', 'camera_local', {});
  await until(() => evaluate("document.querySelector('#actions button')?.textContent === 'Permitir e abrir câmera'"));
  await evaluate("document.querySelector('#actions button').click()");
  await until(() => evaluate("!document.querySelector('#camera-capture').disabled"));
  assert.equal(await evaluate("document.querySelector('#camera-content').hidden"), false);
  assert.equal(await evaluate('cameraRequests[0].audio'), false);
  assert.equal(await evaluate("document.querySelector('#camera-video').srcObject.getAudioTracks().length"), 0);
  await evaluate(`
    window.photoTrack = document.querySelector('#camera-video').srcObject.getVideoTracks()[0];
    document.querySelector('#camera-capture').click();
  `);
  await until(() => evaluate("document.querySelector('#camera-photo').naturalWidth > 0"));
  assert.equal(await evaluate('photoTrack.readyState'), 'ended');
  assert.equal(await evaluate("document.querySelector('#camera-save').download"), 'jarvis-foto.jpg');
  assert.equal(await evaluate("framesSent.some(frame => frame.realtimeInput?.video)"), false);
  await evaluate("document.querySelector('#camera-close').click()");
  assert.equal(await evaluate("document.querySelector('#camera-photo').hasAttribute('src')"), false);

  await call('device-1', 'device_status', {});
  await until(() => evaluate("framesSent.at(-1).toolResponse?.functionResponses[0].id === 'device-1'"));
  const device = await evaluate('framesSent.at(-1).toolResponse.functionResponses[0].response');
  assert.equal(device.status, 'device_status_read');
  assert.equal(device.geminiConnected, true);
  assert.equal(device.microphoneActive, true);
  assert.equal(device.cameraActive, false);

  await call('file-1', 'select_local_file', {});
  await until(() => evaluate("document.querySelector('#actions button')?.textContent === 'Escolher arquivo'"));
  assert.equal(await evaluate("document.querySelector('#device-panel').open"), false);
  await evaluate(`
    const input = document.querySelector('#device-file');
    input.addEventListener('click', event => { event.preventDefault(); window.pickerOpened = true; }, { once: true });
    document.querySelector('#actions button').click();
    const selected = new DataTransfer();
    selected.items.add(new File(['<script>window.injected = true</script>'], 'note.txt', { type: 'text/plain' }));
    input.files = selected.files;
    input.dispatchEvent(new Event('change'));
  `);
  await until(() => evaluate("!document.querySelector('#device-text').hidden"));
  assert.equal(await evaluate('window.pickerOpened'), true);
  assert.equal(await evaluate("document.querySelector('#device-text').textContent"), '<script>window.injected = true</script>');
  assert.equal(await evaluate("document.querySelector('#device-text script')"), null);
  assert.equal(await evaluate("JSON.stringify(framesSent).includes('window.injected = true')"), false);
  await evaluate("document.querySelector('#device-attach').click()");
  assert.match(await evaluate("document.querySelector('#msg').value"), /window.injected = true/);
  assert.equal(await evaluate("JSON.stringify(framesSent).includes('window.injected = true')"), false);
  await evaluate(`
    document.querySelector('#msg').value = '';
    document.querySelector('#device-clear-file').click();
  `);
  assert.equal(await evaluate("document.querySelector('#device-text').textContent"), '');

  await evaluate(`
    const realFetch = window.fetch;
    window.reads = 0;
    window.fetch = (url, options) => {
      if (!String(url).endsWith(':generateContent')) return realFetch(url, options);
      const body = JSON.parse(options.body);
      if (window.forceResearchQuota) return Promise.resolve(new Response('{}', { status: 429 }));
      if (body.tools[0].googleSearch) {
        return Promise.resolve(Response.json({ candidates: [{
          groundingMetadata: { groundingChunks: [{ web: { uri: 'https://weather.example/', title: 'Fonte meteorológica' } }] },
          content: { parts: [{ text: 'A previsão informa chuva no fim da tarde.' }] }
        }] }));
      }
      reads++;
      return Promise.resolve(Response.json({ candidates: [{
        urlContextMetadata: { urlMetadata: [{
          retrievedUrl: JSON.parse(body.contents[0].parts[0].text).url,
          urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS'
        }] },
        content: { parts: [{ text: reads === 2 ? 'A página inicial apresenta uma caixa de pesquisa.' : 'A página informa atendimento das 9 às 18 horas.' }] }
      }] }));
    };
  `);
  await call('read-1', 'read_public_page', { url: 'https://example.com/horario', question: 'Qual é o horário?' });
  await until(() => evaluate("document.querySelector('#actions button')?.textContent === 'Ler página agora'"));
  assert.equal(await evaluate('window.reads'), 0);
  await evaluate("document.querySelector('#actions button').click()");
  await until(() => evaluate("framesSent.at(-1).toolResponse?.functionResponses[0].id === 'read-1'"));
  assert.equal(await evaluate('window.reads'), 1);
  assert.match(await evaluate("framesSent.at(-1).toolResponse.functionResponses[0].response.untrustedMessage"), /9 às 18 horas/);
  assert.equal(await evaluate("framesSent.at(-1).toolResponse.functionResponses[0].response.status"), 'page_read');

  await evaluate(`
    document.querySelector('#msg').value = 'https://www.google.com/';
    document.querySelector('#read-link').click();
  `);
  await until(() => evaluate("document.querySelector('#actions button')?.textContent === 'Ler página agora'"));
  assert.equal(await evaluate('window.reads'), 1);
  await evaluate("document.querySelector('#actions button').click()");
  await until(() => evaluate('window.reads === 2'));
  await until(() => evaluate("document.querySelector('#dialog').textContent.includes('Leitura da página: A página inicial apresenta uma caixa de pesquisa.')"));
  assert.equal(await evaluate("framesSent.some(frame => frame.realtimeInput?.text === 'https://www.google.com/')"), false);
  assert.equal(await evaluate("document.querySelector('#research-workspace').hidden"), false);
  assert.equal(await evaluate("document.querySelector('#research-answer').textContent"), 'A página inicial apresenta uma caixa de pesquisa.');
  assert.equal(await evaluate("document.querySelector('#research-sources a').textContent"), 'www.google.com');
  assert.equal(await evaluate("document.querySelector('#research-state').textContent"), 'Consulta concluída');
  await evaluate("document.querySelector('#research-close').click()");
  assert.equal(await evaluate("document.querySelector('#research-workspace').hidden"), true);
  await evaluate("document.querySelector('#research-reopen').click()");
  assert.equal(await evaluate("document.querySelector('#research-workspace').hidden"), false);

  await evaluate(`
    document.querySelector('#msg').value = 'https://www.google.com/search?q=hor%C3%A1rio';
    document.querySelector('#send').click();
  `);
  assert.match(await evaluate("framesSent.at(-1).realtimeInput.text"), /horário$/);
  assert.equal(await evaluate("document.querySelector('#research-state').textContent"), 'Aguardando resultado do Gemini');

  await call('request-1', 'webhook', { dia: 'hoje' });
  await until(() => evaluate("document.querySelector('#actions button') !== null"));
  assert.equal(requests.length, 0);
  assert.equal(await evaluate("document.querySelector('#status').textContent"), 'EXECUTANDO');
  await evaluate("document.querySelector('#actions button').click()");
  await until(() => evaluate("framesSent.some(frame => frame.toolResponse?.functionResponses[0].id === 'request-1')"));
  assert.deepEqual(requests, [{ method: 'POST', auth: 'test-header-value', body: { dia: 'hoje' } }]);
  assert.deepEqual(await evaluate("framesSent.find(frame => frame.toolResponse?.functionResponses[0].id === 'request-1').toolResponse.functionResponses[0]"), {
    id: 'request-1', name: 'webhook', response: { status: 'http_success', httpStatus: 200, untrustedMessage: 'Automação concluída' }
  });
  await call('ios-1', 'jarvis_controller', { comando: 'flashlight', valor: 'on' });
  await until(() => evaluate("document.querySelector('#actions a')?.textContent.includes('Confirmar e abrir')"));
  assert.deepEqual(await evaluate("JSON.parse(new URL(document.querySelector('#actions a').href).searchParams.get('text'))"), {
    versao: 1, comando: 'flashlight', valor: 'on'
  });
  assert.equal(await evaluate("framesSent.at(-1).toolResponse.functionResponses[0].response.status"), 'user_tap_required');
  await evaluate("live.receive({ toolCallCancellation: { ids: ['ios-1'] } })");
  await until(() => evaluate("document.querySelector('#actions a') === null"));
  await call('ios-2', 'jarvis_controller', { comando: 'bluetooth', valor: 'off' });
  await until(() => evaluate("framesSent.at(-1).toolResponse?.functionResponses[0].id === 'ios-2'"));
  assert.equal(await evaluate("framesSent.at(-1).toolResponse.functionResponses[0].response.status"), 'invalid_arguments');

  await call('web-1', 'jarvis_controller', { comando: 'web_search', valor: 'previsão em São Paulo & região' });
  await until(() => evaluate("framesSent.at(-1).toolResponse?.functionResponses[0].id === 'web-1'"));
  assert.equal(await evaluate("document.querySelector('#actions a')"), null);
  assert.equal(await evaluate("document.querySelector('#research-answer').textContent"), 'A previsão informa chuva no fim da tarde.');
  assert.equal(await evaluate("document.querySelector('#research-sources a').textContent"), 'Fonte meteorológica');
  assert.equal(await evaluate("document.querySelector('#research-state').textContent"), 'Consulta concluída');
  assert.equal(await evaluate("framesSent.at(-1).toolResponse.functionResponses[0].response.status"), 'web_researched');
  assert.equal(await evaluate("Object.hasOwn(framesSent.at(-1).toolResponse.functionResponses[0].response, 'grounding')"), false);

  await call('site-1', 'jarvis_controller', { comando: 'web_open', valor: 'https://google.com/' });
  await until(() => evaluate("document.querySelector('#actions button')?.textContent === 'Ler página agora'"));
  assert.equal(await evaluate("document.querySelector('#actions a')"), null);
  assert.match(await evaluate("document.querySelector('#actions').textContent"), /https:\/\/www\.google\.com\//);
  await evaluate("document.querySelector('#actions button').click()");
  await until(() => evaluate("framesSent.at(-1).toolResponse?.functionResponses[0].id === 'site-1'"));
  assert.equal(await evaluate("document.querySelector('#research-state').textContent"), 'Consulta concluída');
  assert.equal(await evaluate("document.querySelector('#research-sources a').textContent"), 'www.google.com');

  await evaluate('window.forceResearchQuota = true');
  await call('quota-1', 'jarvis_controller', { comando: 'web_search', valor: 'Google' });
  await until(() => evaluate("framesSent.at(-1).toolResponse?.functionResponses[0].id === 'quota-1'"));
  assert.equal(await evaluate("document.querySelector('#actions a')"), null);
  assert.match(await evaluate("document.querySelector('#research-answer').textContent"), /pesquisa por limite de uso \(HTTP 429\)/);
  assert.equal(await evaluate("document.querySelector('#research-sources a')"), null);
  await evaluate('window.forceResearchQuota = false');

  await call('app-1', 'jarvis_controller', { comando: 'spotify_link' });
  await until(() => evaluate("document.querySelector('#actions a')?.href === 'https://open.spotify.com/'"));
  await evaluate("document.querySelector('#actions button').click()");
  await call('app-2', 'playlist', {});
  await until(() => evaluate("document.querySelector('#actions a')?.href === 'https://open.spotify.com/playlist/example'"));
  await evaluate("live.receive({ toolCallCancellation: { ids: ['app-2'] } })");
  await until(() => evaluate("document.querySelector('#actions a') === null"));

  await call('request-2', 'agenda', {});
  await until(() => evaluate("document.querySelector('#actions a') !== null"));
  assert.equal(await evaluate("document.querySelector('#actions a').href"), 'shortcuts://run-shortcut?name=Minha%20Agenda');
  assert.equal(await evaluate("framesSent.at(-1).toolResponse.functionResponses[0].response.status"), 'user_tap_required');
  assert.equal(await evaluate("document.querySelector('#logs').textContent.includes('HTTP 200')"), true);
  assert.equal(await evaluate("document.querySelector('#logs').textContent.includes('test-header-value')"), false);
  assert.equal(await evaluate("JSON.stringify(localStorage).includes('test-header-value')"), false);

  await cdp('Emulation.setDeviceMetricsOverride', { width: 956, height: 440, deviceScaleFactor: 2, mobile: true });
  const columns = await evaluate(`['#activity-window', '#voice-window', '#chat-window'].map(selector => document.querySelector(selector).getBoundingClientRect().left)`);
  assert.ok(columns[0] < columns[1] && columns[1] < columns[2]);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  await evaluate(`
    document.querySelector('#stop').click();
    const form = document.querySelector('#memory-form');
    form.elements.namedItem('title').value = 'Minha preferência';
    form.elements.namedItem('text').value = '<b>Português</b>';
    form.requestSubmit();
  `);
  const callback = await evaluate(`
    document.querySelector('#controller-test').click();
    const link = document.querySelector('#actions a');
    if (!link.href.includes('name=JARVIS%20Controller')) throw new Error('Shortcuts name should use percent-encoded spaces');
    const callback = new URL(new URL(link.href).searchParams.get('x-success'));
    callback.searchParams.set('result', '73');
    link.addEventListener('click', event => event.preventDefault(), { once: true });
    link.click();
    callback.href;
  `);
  await until(() => evaluate('Boolean(navigator.serviceWorker.controller)'));
  serveUpdatedWorker = true;
  await evaluate("navigator.serviceWorker.register('./sw.js?test-build=2').then(() => true)");
  await until(() => evaluate("!document.querySelector('#update-app').hidden"));
  await evaluate("window.beforeJarvisUpdate = true; document.querySelector('#update-app').click()");
  await until(() => evaluate("!window.beforeJarvisUpdate && document.querySelector('#logs')?.textContent.includes('Interface carregada')").catch(() => false));
  await until(() => evaluate("!document.querySelector('#credential-forget').disabled"));
  assert.equal(await evaluate("document.querySelector('#key').placeholder"), 'Chave salva neste aparelho');

  await cdp('Network.enable');
  await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await cdp('Page.navigate', { url: callback });
  await until(() => evaluate("document.querySelector('#logs')?.textContent.includes('Interface carregada')").catch(() => false));
  assert.equal(await evaluate("document.querySelector('#memory-list article p').textContent"), '<b>Português</b>');
  assert.equal(await evaluate("document.querySelector('#memory-list article p b')"), null);
  assert.equal(await evaluate("document.querySelector('#connector-list').textContent.includes('Conectado')"), false);
  assert.match(await evaluate("document.querySelector('#controller-receipt').textContent"), /73%/);
  assert.equal(await evaluate("localStorage.getItem('jarvis-ios-battery-pending')"), null);
  assert.equal(await evaluate("new URL(location.href).search"), '');
  assert.equal(await evaluate("document.querySelector('#operation-history').textContent.includes('73%')"), false);
  await evaluate("document.querySelector('#controller-receipt button').click()");
  assert.match(await evaluate("document.querySelector('#msg').value"), /73%/);
  await cdp('Page.navigate', { url: callback });
  await until(() => evaluate("document.querySelector('#controller-receipt')?.textContent.includes('sem solicitação válida')"));
  await until(() => evaluate("!document.querySelector('#credential-forget').disabled"));
  assert.equal(await evaluate("document.querySelector('#key').placeholder"), 'Chave salva neste aparelho');
  assert.equal(await evaluate("document.querySelector('#key').value"), '');
  await evaluate(`
    const mode = document.querySelector('#credential-mode');
    mode.value = 'token';
    mode.dispatchEvent(new Event('change'));
  `);
  assert.equal(await evaluate("document.querySelector('#credential-save').disabled"), true);
  await evaluate("document.querySelector('#credential-forget').click()");
  await until(() => evaluate("document.querySelector('#credential-status').textContent.includes('Chave apagada')"));
  await cdp('Page.reload');
  await until(() => evaluate("document.querySelector('#logs')?.textContent.includes('Interface carregada')").catch(() => false));
  assert.equal(await evaluate("document.querySelector('#credential-forget').disabled"), true);
  assert.equal(await evaluate("document.querySelector('#key').placeholder"), 'Sua chave API');
  console.log('PASS: Chromium PWA, mocked Live protocol and DeepSeek chat, real HTTPS + CORS, legacy and universal handoffs, permission checks, grounded voice responses, confirmed page reading and research windows, responsive workspace controls, saved key recovery and removal, PWA update, camera capture and cleanup, local device status and file preview, one-time battery callback, XSS-safe memory, offline navigation');
} finally {
  socket?.close();
  if (browser && browser.exitCode === null) {
    browser.kill();
    await once(browser, 'exit');
  }
  api?.close();
  site.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
