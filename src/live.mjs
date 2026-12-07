import { initResearchWorkspace, showResearch } from './research-workspace.mjs';
import { pageFromMessage, pageReaderTool, pageStatus } from './page-reader.mjs';
import { initWorkspace, revealWindow } from './workspace.mjs';
import { initCredentials } from './credentials.mjs';
import { $, cancelActions, endActions, initPanels, recordTranscript, refreshDevicePanel, sessionAgent, toolSnapshot } from './panels.mjs';
import { pcm, Playback } from './audio.mjs';
import { liveURL, setupMessage } from './protocol.mjs';
import { collectGrounding, renderGrounding } from './grounding.mjs';
import { animate } from './orb.mjs';

const credentials = initCredentials();
let session;
let phase = 'STANDBY';
const labels = {
  STANDBY: 'STANDBY', CONNECTING: 'CONECTANDO', LISTENING: 'ESCUTANDO',
  PROCESSING: 'PROCESSANDO', SPEAKING: 'FALANDO', EXECUTING: 'EXECUTANDO', ERROR: 'FALHA'
};

function log(message) {
  const view = $('logs');
  view.textContent = (view.textContent + new Date().toLocaleTimeString('pt-BR') + ' > ' + message + '\n').slice(-12000);
  view.scrollTop = view.scrollHeight;
}

function state(value) {
  phase = value;
  if ($('status').textContent !== labels[value]) $('status').textContent = labels[value];
}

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
  if (session !== current || current.socket?.readyState !== WebSocket.OPEN) return;
  current.socket.send(JSON.stringify(data));
}

function stop(reason = '[CORE] Sessão encerrada', failed = false) {
  const current = session;
  session = undefined;
  endActions();
  if (current) {
    clearTimeout(current.timer);
    current.playback?.clear();
    if (current.processor) {
      current.processor.onaudioprocess = null;
      current.processor.disconnect();
    }
    current.input?.disconnect();
    current.stream?.getTracks().forEach(track => track.stop());
    if (current.socket) {
      current.socket.onclose = null;
      current.socket.close();
    }
    current.context?.close().catch(() => {});
    current.credential = '';
    $('key').value = '';
  }
  $('start').disabled = false;
  $('stop').disabled = true;
  $('send').disabled = true;
  $('read-link').disabled = true;
  state(failed ? 'ERROR' : 'STANDBY');
  log(reason);
  refreshDevicePanel();
}

function startCapture(current) {
  current.ready = true;
  clearTimeout(current.timer);
  $('settings').open = false;
  $('dialog').textContent = '';
  const { context } = current;
  current.input = context.createMediaStreamSource(current.stream);
  // Preserve the iOS-tested capture path from 1.0.
  current.processor = context.createScriptProcessor(2048, 1, 1);
  current.processor.onaudioprocess = event => {
    if (session !== current || current.agent.busy) return;
    const { data, level } = pcm(event.inputBuffer.getChannelData(0), context.sampleRate);
    current.level = level;
    if (current.socket.bufferedAmount < 262144) {
      send(current, { realtimeInput: { audio: { data, mimeType: 'audio/pcm;rate=16000' } } });
    }
  };
  const mute = context.createGain();
  mute.gain.value = 0;
  current.input.connect(current.processor);
  current.processor.connect(mute);
  mute.connect(context.destination);
  log('[CORE] Gemini Live conectado');
  log('[VOICE] Sessão de áudio iniciada com Charon configurada');
  if (current.webSearch) log('[WEB] Google Search habilitado nesta conversa');
  refreshState();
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

function receive(current, message) {
  if (session !== current) return;
  if (message.error) {
    stop('[CORE] O Gemini retornou um erro nesta sessão', true);
    return;
  }
  if (message.setupComplete !== undefined && !current.ready) startCapture(current);
  if (message.toolCallCancellation?.ids) cancelActions(message.toolCallCancellation.ids);
  if (message.toolCall && current.ready) {
    current.processing = true;
    log('[AGENT] Solicitação de ferramenta recebida');
    void current.agent.handle(message.toolCall.functionCalls, current.revisions).then(functionResponses => {
      if (functionResponses.length) send(current, { toolResponse: { functionResponses } });
      refreshState();
    }).catch(() => {
      if (session === current) stop('[AGENT] Falha ao processar ferramentas', true);
    });
  }
  if (message.serverContent && current.ready) handleContent(current, message.serverContent);
  if (message.goAway) log('[CORE] O servidor informou encerramento próximo');
}

$('start').onclick = async () => {
  const credential = $('key').value.trim();
  const model = $('model').value.trim().replace(/^models\//, '');
  const mode = $('credential-mode').value;
  const webSearch = $('web-search').checked;
  if ((!credential && !(mode === 'key' && credentials.hasSavedKey)) || !/^[\w.-]+$/.test(model)) {
    revealWindow('settings-window', { scroll: true });
    $('settings').open = true;
    log('[CORE] Informe a credencial e um identificador de modelo válido');
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    log('[INPUT] Microfone indisponível. Abra em HTTPS no Safari');
    state('ERROR');
    return;
  }
  const { functions, revisions } = toolSnapshot({ canReadPages: mode === 'key' });
  const current = {
    credential, revisions, webSearch, agent: sessionAgent(log, refreshState, () => mode === 'key' ? current.credential : '', (result, kind) => {
      if (session === current) displayPage(current, result, kind === 'web_research');
    }), inputText: '', outputText: '',
    level: 0, processing: false, ready: false
  };
  session = current;
  $('start').disabled = true;
  $('stop').disabled = false;
  state('CONNECTING');
  try {
    current.context = new (window.AudioContext || window.webkitAudioContext)();
    current.playback = new Playback(current.context, refreshState);
    await current.context.resume();
    if (session !== current) return;
    if (!current.credential) {
      const saved = await credentials.loadKey();
      if (session !== current) return;
      if (!saved) {
        stop('[CORE] Chave salva indisponível. Informe a chave novamente', true);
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
    const socket = new WebSocket(liveURL(current.credential, mode));
    current.socket = socket;
    current.timer = setTimeout(() => {
      if (session === current && !current.ready) stop('[CORE] Tempo limite de conexão. Verifique modelo e cota', true);
    }, 25000);
    socket.onopen = () => send(current, setupMessage(model, functions, webSearch));
    let incoming = Promise.resolve();
    socket.onmessage = event => {
      incoming = incoming.then(async () => {
        if (session !== current) return;
        receive(current, JSON.parse(typeof event.data === 'string' ? event.data : await event.data.text()));
      }).catch(() => {
        if (session === current) stop('[CORE] Evento Live inválido', true);
      });
    };
    socket.onerror = () => {
      if (session === current) stop('[CORE] Falha de conexão. Confira internet, credencial e modelo', true);
    };
    socket.onclose = event => {
      if (session === current) stop('[CORE] Conexão encerrada pelo serviço · código ' + event.code, event.code !== 1000);
    };
  } catch {
    if (session === current) stop('[CORE] Falha ao iniciar áudio ou conexão', true);
  }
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
document.addEventListener('visibilitychange', () => {
  if (document.hidden && session) stop('[CORE] Sessão encerrada ao sair da tela por privacidade');
});
initWorkspace();
initResearchWorkspace();
initPanels(log, refreshState, () => ({
  geminiConnected: Boolean(session?.ready && session.socket.readyState === WebSocket.OPEN),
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
