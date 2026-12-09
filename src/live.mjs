import { brokerSettings, brokerToken } from './broker.mjs';
import { initResearchWorkspace, showResearch } from './research-workspace.mjs';
import { pageFromMessage, pageReaderTool, pageStatus } from './page-reader.mjs';
import { initWorkspace, revealWindow } from './workspace.mjs';
import { initCredentials } from './credentials.mjs';
import { $, cancelActions, endActions, initPanels, recordTranscript, refreshDevicePanel, sessionAgent, toolSnapshot } from './panels.mjs';
import { pcm, Playback, SilenceGate } from './audio.mjs';
import { LiveTransport, SocketSlot, safeDiagnostic } from './live-transport.mjs';
import { collectGrounding, renderGrounding } from './grounding.mjs';
import { animate } from './orb.mjs';

const credentials = initCredentials();
const socketSlot = new SocketSlot();
let session;
let diagnostic;
let phase = 'STANDBY';
const labels = {
  STANDBY: 'STANDBY', CONNECTING: 'CONECTANDO', LISTENING: 'ESCUTANDO',
  PROCESSING: 'PROCESSANDO', SPEAKING: 'FALANDO', EXECUTING: 'EXECUTANDO', ERROR: 'FALHA'
};

const modelChoice = $('model-choice');
modelChoice.onchange = () => { $('custom-model').hidden = modelChoice.value !== 'custom'; };

function selectedModel() {
  return modelChoice.value === 'custom' ? $('model').value.trim().replace(/^models\//, '') : modelChoice.value;
}

function log(message) {
  const view = $('logs');
  view.textContent = (view.textContent + new Date().toLocaleTimeString('pt-BR') + ' > ' + message + '\n').slice(-12000);
  view.scrollTop = view.scrollHeight;
}

function state(value) {
  phase = value;
  if ($('status').textContent !== labels[value]) $('status').textContent = labels[value];
}

function openConnectionSettings() {
  revealWindow('settings-window', { scroll: true });
  $('settings').open = true;
}

function connectionDetail(message = '', settings = false) {
  const detail = $('connection-detail');
  detail.textContent = message;
  detail.hidden = !message;
  $('connection-settings').hidden = !settings;
}

function rejectionMessage(failure, mode = 'key') {
  if (!failure.invalidKey) return failure.label;
  const advice = mode === 'token' ? 'Emita um novo token Gemini Live.' :
    'Cole uma chave válida do Google AI Studio. Se salvou uma chave incorreta, substitua-a em Ajustes.';
  return 'O Gemini recusou a credencial. ' + advice + ' ' + failure.label;
}

$('connection-settings').onclick = openConnectionSettings;

function refreshState() {
  const current = session;
  if (!current?.ready) return;
  if (current.agent.busy) state('EXECUTING');
  else if (current.playback.sources.size) state('SPEAKING');
  else if (current.processing) state('PROCESSING');
  else state('LISTENING');
  $('send').disabled = current.agent.busy;
  $('read-link').disabled = current.agent.busy;
}

function transcript(current, who, value, grounding) {
  const sources = renderGrounding(grounding);
  if (!value && !sources) return;
  const view = $('dialog');
  const entry = document.createElement('div');
  if (value) entry.textContent = who + ': ' + value;
  if (sources) entry.append(sources);
  view.append(entry);
  if (view.childElementCount > 60) view.firstElementChild.remove();
  view.scrollTop = view.scrollHeight;
  if (value && !grounding?.searched) recordTranscript(who, value, [current.credential]);
}

function send(current, data) {
  if (session === current && current.transport?.ready) current.transport.send(data);
}

function stop(reason = '[CORE] Sessão encerrada', failed = false, detail = reason) {
  const current = session;
  session = undefined;
  endActions();
  if (current) {
    current.request?.abort();
    current.transport?.stop();
    current.playback?.clear();
    if (current.processor) {
      current.processor.onaudioprocess = null;
      current.processor.disconnect();
    }
    current.input?.disconnect();
    current.mute?.disconnect();
    current.stream?.getTracks().forEach(track => track.stop());
    current.context?.close().catch(() => {});
    current.credential = '';
    $('key').value = '';
  }
  $('start').disabled = Boolean(diagnostic);
  $('live-diagnose').disabled = false;
  $('stop').disabled = true;
  $('send').disabled = true;
  $('read-link').disabled = true;
  state(failed ? 'ERROR' : 'STANDBY');
  connectionDetail(failed ? detail : '', failed);
  log(reason);
  refreshDevicePanel();
}

function startCapture(current, resumed) {
  current.ready = true;
  connectionDetail(current.fallbackModel
    ? 'Modelo ativo: ' + current.fallbackModel + ' · voz Charon.' : '');
  if (!current.processor) {
    $('settings').open = false;
    $('dialog').textContent = '';
    const { context } = current;
    current.input = context.createMediaStreamSource(current.stream);
    // Keep the existing Safari capture path.
    current.processor = context.createScriptProcessor(2048, 1, 1);
    current.gate = new SilenceGate(data => send(current, {
      realtimeInput: data === null ? { audioStreamEnd: true } : { audio: { data, mimeType: 'audio/pcm;rate=16000' } }
    }));
    current.processor.onaudioprocess = event => {
      if (session !== current || !current.ready || current.agent.busy || current.transport.bufferedAmount >= 262144) {
        current.gate.reset();
        return;
      }
      const samples = event.inputBuffer.getChannelData(0);
      const frame = pcm(samples, context.sampleRate);
      current.level = frame.level;
      current.gate.push(frame, samples.length / context.sampleRate * 1000);
    };
    current.mute = context.createGain();
    current.mute.gain.value = 0;
    current.input.connect(current.processor);
    current.processor.connect(current.mute);
    current.mute.connect(context.destination);
    log('[VOICE] Captura iniciada · Charon configurada');
    if (current.webSearch) log('[WEB] Google Search habilitado no Live');
  }
  current.gate.reset();
  log(resumed ? '[LIVE] Sessão retomada com o contexto do servidor.' :
    current.reconnecting ? '[LIVE] Nova sessão confirmada. O contexto anterior permanece apenas na interface.' :
    '[LIVE] Setup confirmado pelo Gemini.');
  log('[LIVE] Modelo ativo: ' + current.transport.model + '.');
  current.reconnecting = false;
  refreshState();
  refreshDevicePanel();
}

function reconnect(current) {
  if (session !== current) return;
  current.reconnecting = true;
  current.ready = false;
  current.processing = false;
  current.level = 0;
  current.inputText = current.outputText = '';
  current.grounding = undefined;
  current.explicitSearch = current.researchedWithTool = false;
  current.gate?.reset();
  current.playback?.clear();
  endActions();
  $('send').disabled = $('read-link').disabled = true;
  state('CONNECTING');
  refreshDevicePanel();
}

function handleContent(current, content) {
  if (content.interrupted) {
    current.processing = false;
    current.outputText = '';
    current.grounding = undefined;
    current.playback.clear();
    log('[VOICE] Resposta interrompida');
  }
  if (content.inputTranscription?.text) {
    if (!current.inputText) log('[INPUT] Transcrição de voz recebida');
    current.inputText = (current.inputText + content.inputTranscription.text).slice(-16000);
    current.processing = true;
  }
  if (current.webSearch && content.groundingMetadata && !content.interrupted) {
    current.grounding ??= { sources: new Map(), suggestions: '', searched: false };
    collectGrounding(current.grounding, content.groundingMetadata);
  }
  if (content.outputTranscription?.text) {
    current.outputText = (current.outputText + content.outputTranscription.text).slice(-16000);
  }
  for (const part of content.modelTurn?.parts ?? []) {
    if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/')) {
      if (!current.playback.sources.size) log('[VOICE] Streaming de áudio recebido');
      current.playback.play(part.inlineData.data, part.inlineData.mimeType);
    } else if (part.text && !part.thought) {
      current.outputText = (current.outputText + part.text).slice(-16000);
    }
  }
  if (content.turnComplete) {
    transcript(current, 'Você', current.inputText);
    if (current.grounding?.searched || current.explicitSearch) {
      showResearch({
        answer: current.outputText, grounding: current.grounding,
        status: current.grounding?.searched ? 'complete' : 'unverified'
      });
      document.getElementById('research-workspace').scrollIntoView({ block: 'start' });
      transcript(current, 'Jarvis', current.outputText, { searched: true, sources: new Map() });
      current.explicitSearch = false;
    } else {
      transcript(current, 'Jarvis', current.outputText, current.researchedWithTool ? { searched: true, sources: new Map() } : undefined);
    }
    if (current.grounding?.searched) log('[WEB] Referências de pesquisa recebidas do Gemini');
    current.grounding = undefined;
    current.researchedWithTool = false;
    current.inputText = current.outputText = '';
    current.processing = false;
  }
  refreshState();
}

function receive(current, message, socket) {
  if (session !== current) return;
  if (message.toolCallCancellation?.ids) cancelActions(message.toolCallCancellation.ids);
  if (message.toolCall && current.ready) {
    current.processing = true;
    log('[AGENT] Solicitação de ferramenta recebida');
    void current.agent.handle(message.toolCall.functionCalls, current.revisions).then(functionResponses => {
      if (functionResponses.length && current.transport.socket === socket && current.transport.ready) send(current, { toolResponse: { functionResponses } });
      refreshState();
    }).catch(() => {
      if (session === current) stop('[AGENT] Falha ao processar ferramentas', true);
    });
  }
  if (message.serverContent && current.ready) handleContent(current, message.serverContent);
}

function geminiCredentialError(credential, mode = 'key') {
  if (mode === 'key' && credential.startsWith('sk-')) {
    return 'Chave incompatível com o Gemini. Use uma chave API do Google AI Studio.';
  }
  return '';
}

$('start').onclick = async () => {
  if (session || diagnostic) return;
  const credential = $('key').value.trim();
  const model = selectedModel();
  const validModel = /^gemini-[\w.-]+$/i.test(model);
  const mode = $('credential-mode').value;
  const webSearch = $('web-search').checked;
  const credentialError = geminiCredentialError(credential, mode);
  if (credentialError) {
    $('diagnostic-status').textContent = credentialError;
    connectionDetail(credentialError, true);
    state('ERROR');
    openConnectionSettings();
    return;
  }
  const stored = mode === 'key' ? credentials.hasSavedKey : mode === 'broker' && credentials.hasSavedBroker;
  if ((!credential && !stored) || !validModel) {
    const message = validModel ? 'Informe sua credencial Gemini em Ajustes.' : 'Selecione um modelo Gemini Live válido.';
    connectionDetail(message, true);
    state('ERROR');
    openConnectionSettings();
    log('[CORE] ' + message);
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    const message = 'Microfone indisponível. Abra em HTTPS no Safari.';
    connectionDetail(message);
    log('[INPUT] ' + message);
    state('ERROR');
    return;
  }
  const { functions, revisions } = toolSnapshot({ canReadPages: mode === 'key' });
  const current = {
    credential: mode === 'broker' ? '' : credential, model, revisions, webSearch, agent: sessionAgent(log, refreshState, () => mode === 'key' ? current.credential : '', (result, kind) => {
      if (session === current) displayPage(current, result, kind === 'web_research');
    }), inputText: '', outputText: '',
    level: 0, processing: false, ready: false
  };
  if (mode === 'broker') current.request = new AbortController();
  session = current;
  connectionDetail();
  $('start').disabled = true;
  $('live-diagnose').disabled = true;
  $('stop').disabled = false;
  state('CONNECTING');
  try {
    current.context = new (window.AudioContext || window.webkitAudioContext)();
    current.playback = new Playback(current.context, refreshState);
    await current.context.resume();
    if (session !== current) return;
    let server;
    if (mode === 'broker') {
      server = credential ? brokerSettings($('broker-url').value.trim(), credential) : await credentials.loadBroker();
      if (session !== current) return;
      if (!server) {
        stop('[CORE] Informe o endereço HTTPS /live-token e o código do seu servidor.', true);
        openConnectionSettings();
        return;
      }
    } else if (!current.credential) {
      const saved = await credentials.loadKey();
      if (session !== current) return;
      if (!saved) {
        stop('[CORE] Chave salva indisponível. Informe a chave novamente', true);
        return;
      }
      const error = geminiCredentialError(saved);
      if (error) {
        $('diagnostic-status').textContent = error;
        stop('[CORE] ' + error, true);
        openConnectionSettings();
        return;
      }
      current.credential = saved;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    if (session !== current) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    current.stream = stream;
    log('[INPUT] Microfone autorizado');
    current.transport = new LiveTransport({
      slot: socketSlot, getCredential: () => current.credential, model,
      mode: mode === 'broker' ? 'token' : mode, functions, webSearch, log,
      issueCredential: server && (async () => {
        current.credential = await brokerToken(server, current.request.signal);
        if (session === current) log('[LIVE] Token temporário emitido pelo servidor.');
      }),
      resumeSafe: () => !current.processing && !current.agent.busy && !current.playback.sources.size,
      onReady: resumed => startCapture(current, resumed),
      onMessage: (message, socket) => receive(current, message, socket),
      onRetry: fallbackModel => {
        reconnect(current);
        if (fallbackModel) {
          current.fallbackModel = fallbackModel;
          connectionDetail('Tentando conectar ao modelo ' + fallbackModel + ' · voz Charon.');
        }
      },
      onStop: failure => {
        if (session === current) stop('[LIVE] Sessão encerrada · ' + failure.label, failure.code !== 1000, rejectionMessage(failure, mode === 'broker' ? 'token' : mode));
      }
    });
    current.transport.start();
  } catch (error) {
    if (session === current) stop('[CLIENTE] Falha ao iniciar o áudio · ' +
      safeDiagnostic(error?.name + ': ' + error?.message, [current.credential]), true);
  }
};

function endDiagnostic(message) {
  if (!diagnostic) return;
  diagnostic.request?.abort();
  diagnostic.transport?.stop();
  diagnostic.key = '';
  diagnostic = undefined;
  $('start').disabled = $('live-diagnose').disabled = false;
  $('diagnostic-status').textContent = message;
  log('[DIAGNÓSTICO] ' + message);
}

$('live-diagnose').onclick = async () => {
  if (session || diagnostic) return;
  const mode = $('credential-mode').value;
  if (mode === 'token') {
    $('diagnostic-status').textContent = 'Use Chave API pessoal no diagnóstico. Um teste poderia consumir o token Live.';
    return;
  }
  const model = selectedModel();
  if (!/^gemini-[\w.-]+$/i.test(model)) {
    $('diagnostic-status').textContent = 'Informe um modelo Live válido.';
    return;
  }
  const probe = diagnostic = { key: $('key').value.trim() };
  $('start').disabled = $('live-diagnose').disabled = true;
  $('diagnostic-status').textContent = 'Verificando o setup do Gemini para ' + model + '…';
  if (mode === 'broker') {
    probe.request = new AbortController();
    const server = probe.key ? brokerSettings($('broker-url').value.trim(), probe.key) : await credentials.loadBroker();
    if (diagnostic !== probe) return;
    if (!server) { endDiagnostic('Informe o endereço HTTPS /live-token e o código do seu servidor.'); return; }
    try {
      probe.key = await brokerToken(server, probe.request.signal);
    } catch (error) {
      if (diagnostic === probe) endDiagnostic(error.message);
      return;
    }
  } else if (!probe.key) probe.key = await credentials.loadKey();
  if (diagnostic !== probe) return;
  if (!probe.key) {
    endDiagnostic('Informe uma chave API Gemini.');
    return;
  }
  const error = geminiCredentialError(probe.key, mode);
  if (error) {
    endDiagnostic(error);
    return;
  }
  const { functions } = toolSnapshot({ canReadPages: mode === 'key' });
  probe.transport = new LiveTransport({
    slot: socketSlot, getCredential: () => probe.key, model, mode: mode === 'broker' ? 'token' : 'key', functions,
    webSearch: $('web-search').checked, log, diagnostic: true,
    onReady: () => {
      connectionDetail();
      state('STANDBY');
      endDiagnostic('Setup confirmado para ' + model + ' com Charon. Nenhum áudio foi enviado.');
    },
    onMessage: () => {},
    onStop: failure => endDiagnostic(rejectionMessage(failure, mode === 'broker' ? 'token' : mode))
  });
  probe.transport.start();
};

$('stop').onclick = () => stop();
function displayPage(current, result, isSearch = false) {
  if (result.status === 'started' || result.status === 'page_fetching') {
    showResearch({ status: isSearch ? 'searching' : result.status === 'started' ? 'confirming' : 'reading' });
    return;
  }
  if (result.status === 'web_researched') current.researchedWithTool = true;
  const message = ['page_read', 'web_researched'].includes(result.status) ? result.untrustedMessage : pageStatus[result.status];
  if (!message) return;
  showResearch({ answer: message, source: result.source, grounding: result.grounding, status: result.source || result.grounding ? 'complete' : 'failed' });
  revealWindow('chat-window');
  document.getElementById('research-workspace').scrollIntoView({ block: 'start' });
  transcript(current, isSearch ? 'Pesquisa na web' : 'Leitura da página', message, { searched: true, sources: new Map() });
}

async function submitMessage(forceRead = false) {
  const current = session;
  const text = $('msg').value.trim();
  if (!current?.ready || current.agent.busy || !text) return;
  const page = pageFromMessage(text, { force: forceRead });
  if (page?.error || (page?.args && !current.revisions.has(pageReaderTool.id)) || (page?.search && !current.webSearch)) {
    const message = page.error || (page.search
      ? 'Ative “Pesquisar na web durante a conversa” e reinicie a sessão para pesquisar os termos desse link do Google.'
      : 'Inicie uma conversa com Chave API pessoal para ler páginas.');
    displayPage(current, { status: 'page_read', untrustedMessage: message });
    return;
  }
  $('msg').value = '';
  if (page?.args) {
    await current.agent.handle([
      { id: crypto.randomUUID(), name: pageReaderTool.id, args: page.args }
    ], current.revisions);
    return;
  }
  const prompt = page?.search
    ? 'Use Google Search para pesquisar estes termos e responda à pergunta com o conteúdo encontrado. Não encaminhe para o navegador: ' + page.search
    : text;
  if (page?.search) {
    current.explicitSearch = true;
    showResearch({ status: 'searching' });
  }
  send(current, { realtimeInput: { text: prompt } });
  transcript(current, 'Você', text);
  current.processing = true;
  refreshState();
  log('[INPUT] Mensagem de texto enviada');
}

$('send').onclick = () => void submitMessage();
$('read-link').onclick = () => void submitMessage(true);
$('msg').onkeydown = event => {
  if (event.key === 'Enter' && !event.isComposing) $('send').click();
};
function closeInBackground() {
  if (session) stop('[CORE] Sessão encerrada ao sair da tela por privacidade');
  if (diagnostic) endDiagnostic('Teste encerrado ao sair da tela.');
}
window.addEventListener('pagehide', closeInBackground);
document.addEventListener('visibilitychange', () => { if (document.hidden) closeInBackground(); });
initWorkspace();
initResearchWorkspace();
initPanels(log, refreshState, () => ({
  geminiConnected: Boolean(session?.ready && session.transport?.ready),
  microphoneActive: Boolean(session?.stream?.getAudioTracks().some(track => track.readyState === 'live' && track.enabled))
}));
animate($('orb'), () => ({ phase, level: session?.level ?? 0, output: session?.playback.level ?? 0 }));
if ('serviceWorker' in navigator) {
  const workers = navigator.serviceWorker;
  let requestedUpdate = false;
  workers.addEventListener('controllerchange', () => {
    if (requestedUpdate) location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then(registration => {
    const update = $('update-app');
    function showIfWaiting() {
      update.hidden = !registration.waiting || !workers.controller;
    }
    update.onclick = () => {
      if (!registration.waiting) return;
      if (session) stop('[PWA] Conversa encerrada para atualizar o JARVIS');
      if (diagnostic) endDiagnostic('Teste encerrado para atualizar o JARVIS.');
      requestedUpdate = true;
      registration.waiting.postMessage({ type: 'ACTIVATE_JARVIS_UPDATE' });
    };
    const watch = () => registration.installing?.addEventListener('statechange', showIfWaiting);
    watch();
    registration.addEventListener('updatefound', watch);
    showIfWaiting();
  }).catch(() => log('[PWA] Falha ao registrar cache offline'));
}
log('[CORE] Interface carregada');
