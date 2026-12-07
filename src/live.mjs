import { initResearchWorkspace, showResearch } from './research-workspace.mjs';
import { pageFromMessage, pageReaderTool, pageStatus } from './page-reader.mjs';
import { initWorkspace, revealWindow } from './workspace.mjs';
import { controllerId } from './controller.mjs';
import { createDeepSeekChat } from './deepseek.mjs';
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
let deepseek;
let deepseekProbe;
let dictation;
let utterance;
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const webCommands = new Set(['web_open', 'web_search']);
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

function stop(reason = '[CORE] Sessão encerrada', failed = false) {
  const current = session;
  session = undefined;
  endActions();
  if (current) {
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
  log(reason);
  refreshDevicePanel();
}

function startCapture(current, resumed) {
  current.ready = true;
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

const provider = $('ai-provider');

function updateDeepSeekControls() {
  const busy = Boolean(deepseek?.pending || deepseekProbe);
  $('start').disabled = Boolean(deepseek || deepseekProbe);
  $('stop').disabled = !deepseek && !deepseekProbe;
  $('send').disabled = !deepseek || busy;
  $('read-link').disabled = true;
  $('deepseek-talk').disabled = !deepseek || busy || Boolean(dictation) || !SpeechRecognition;
  $('deepseek-speak').disabled = !deepseek?.lastAnswer || busy || Boolean(dictation) || !window.speechSynthesis;
  $('deepseek-test').disabled = Boolean(deepseek || deepseekProbe);
  $('deepseek-key').disabled = $('deepseek-model').disabled = Boolean(deepseek || deepseekProbe);
}

function closeDeepSeek() {
  if (deepseek) endActions();
  const speech = dictation;
  dictation = undefined;
  speech?.abort();
  if (utterance) window.speechSynthesis.cancel();
  utterance = undefined;
  deepseek?.controller.abort();
  deepseekProbe?.abort();
  deepseek = deepseekProbe = undefined;
  $('deepseek-key').value = '';
  $('deepseek-status').textContent = '';
  updateDeepSeekControls();
  state('STANDBY');
}

function configureProvider() {
  if (session) stop('[CORE] Sessão Gemini encerrada ao trocar de provedor');
  if (diagnostic) endDiagnostic('Teste Gemini encerrado ao trocar de provedor.');
  if (provider.value === 'gemini') closeDeepSeek();
  renderProvider();
}

function renderProvider() {
  const useDeepSeek = provider.value === 'deepseek';
  $('settings').hidden = useDeepSeek;
  $('deepseek-settings').hidden = !useDeepSeek;
  $('deepseek-voice').hidden = !useDeepSeek;
  $('voice-provider-badge').textContent = useDeepSeek ? 'DEEPSEEK' : 'CHARON';
  $('voice-title').textContent = useDeepSeek ? 'Núcleo de conversa' : 'Núcleo de voz';
  $('start').textContent = 'Iniciar conversa';
  if (useDeepSeek) updateDeepSeekControls();
}
provider.onchange = configureProvider;
renderProvider();
window.addEventListener('pageshow', renderProvider);

function readDeepSeekKey() {
  const credential = $('deepseek-key').value.trim();
  if (credential && !credential.startsWith('AIza')) return credential;
  $('deepseek-status').textContent = credential
    ? 'Esta chave é do Google. Cole a chave da plataforma DeepSeek.'
    : 'Informe sua chave API DeepSeek.';
  revealWindow('settings-window', { scroll: true });
  $('deepseek-key').focus();
  return null;
}

function startDeepSeek() {
  if (deepseek || deepseekProbe) return;
  const credential = readDeepSeekKey();
  if (!credential) return;
  const { functions, revisions } = toolSnapshot();
  const available = functions.filter(tool => tool.name !== controllerId ||
    tool.parameters.properties.comando.enum.some(command => !webCommands.has(command))).map(tool => {
    if (tool.name !== controllerId) return tool;
    const command = tool.parameters.properties.comando;
    command.enum = command.enum.filter(value => !webCommands.has(value));
    return tool;
  });
  const agent = sessionAgent(log, () => {
    if (deepseek?.agent.busy) state('EXECUTING');
  }, () => '', () => {});
  const client = createDeepSeekChat(credential, $('deepseek-model').value, fetch, {
    functions: available,
    execute: calls => agent.handle(calls.filter(call =>
      available.some(tool => tool.name === call.name) &&
      (call.name !== controllerId || !webCommands.has(call.args?.comando))), revisions)
  });
  deepseek = { credential, client, agent, controller: new AbortController(), pending: false };
  $('dialog').textContent = 'DeepSeek';
  $('deepseek-status').textContent = SpeechRecognition ? 'Fale ou escreva para iniciar.' :
    'Use o teclado ou o ditado do iPhone para escrever no chat.';
  updateDeepSeekControls();
  state('STANDBY');
  revealWindow('chat-window', { scroll: true });
}

$('deepseek-test').onclick = async () => {
  if (provider.value !== 'deepseek' || deepseek || deepseekProbe) return;
  const credential = readDeepSeekKey();
  if (!credential) return;
  const client = createDeepSeekChat(credential, $('deepseek-model').value);
  const probe = deepseekProbe = new AbortController();
  updateDeepSeekControls();
  $('deepseek-status').textContent = 'Aguardando resposta do DeepSeek…';
  try {
    await client.test(probe.signal);
    if (deepseekProbe !== probe) return;
    $('deepseek-status').textContent = 'Conexão confirmada pelo DeepSeek.';
    log('[DEEPSEEK] Teste de conexão confirmado');
  } catch (error) {
    if (deepseekProbe !== probe) return;
    $('deepseek-status').textContent = safeDiagnostic(error.message, [credential]);
    log('[DEEPSEEK] ' + $('deepseek-status').textContent);
  } finally {
    if (deepseekProbe === probe) {
      deepseekProbe = undefined;
      updateDeepSeekControls();
    }
  }
};

function speakDeepSeek(current) {
  if (!current.lastAnswer || !window.speechSynthesis || typeof SpeechSynthesisUtterance !== 'function') return;
  window.speechSynthesis.cancel();
  const voice = utterance = new SpeechSynthesisUtterance(current.lastAnswer);
  voice.lang = 'pt-BR';
  voice.onstart = () => { if (utterance === voice) state('SPEAKING'); };
  voice.onend = () => {
    if (utterance !== voice) return;
    utterance = undefined;
    if (!current.pending && !dictation) state('STANDBY');
  };
  voice.onerror = () => {
    if (utterance !== voice) return;
    voice.onend();
    $('deepseek-status').textContent = 'Leitura indisponível. A resposta está em Conversa.';
  };
  window.speechSynthesis.speak(voice);
}

$('deepseek-speak').onclick = () => { if (deepseek) speakDeepSeek(deepseek); };
$('deepseek-talk').onclick = () => {
  const current = deepseek;
  if (!current || current.pending || dictation || !SpeechRecognition) return;
  const speech = dictation = new SpeechRecognition();
  speech.lang = 'pt-BR';
  speech.onstart = () => { if (dictation === speech) state('LISTENING'); };
  speech.onend = () => {
    if (dictation !== speech) return;
    dictation = undefined;
    updateDeepSeekControls();
    if (!current.pending) state('STANDBY');
  };
  speech.onerror = () => {
    if (dictation === speech) $('deepseek-status').textContent = 'Não consegui usar o ditado. Você pode escrever em Conversa.';
  };
  speech.onresult = event => {
    if (dictation !== speech) return;
    const text = event.results[event.resultIndex]?.[0]?.transcript?.trim();
    if (text) void submitDeepSeek(text, true);
  };
  try {
    if (utterance) {
      utterance = undefined;
      window.speechSynthesis.cancel();
    }
    speech.start();
    updateDeepSeekControls();
  } catch {
    speech.onend();
    $('deepseek-status').textContent = 'O reconhecimento de voz está indisponível. Use o chat ou o ditado do teclado.';
  }
};

async function submitDeepSeek(text, speak = false) {
  const current = deepseek;
  if (!current || current.pending || !text) return;
  const signal = current.controller.signal;
  current.pending = true;
  updateDeepSeekControls();
  state('PROCESSING');
  $('deepseek-status').textContent = 'Aguardando resposta do DeepSeek…';
  try {
    const answer = await current.client.reply(text, signal);
    if (deepseek !== current) return;
    if ($('msg').value.trim() === text) $('msg').value = '';
    transcript(current, 'Você', text);
    transcript(current, 'Jarvis · DeepSeek', answer);
    current.lastAnswer = answer;
    $('deepseek-status').textContent = 'Última resposta recebida do DeepSeek.';
    state('STANDBY');
    log('[DEEPSEEK] Resposta recebida');
    if (speak) speakDeepSeek(current);
  } catch (error) {
    if (deepseek !== current) return;
    const message = safeDiagnostic(error.message, [current.credential]);
    $('deepseek-status').textContent = message;
    transcript(current, 'DeepSeek', message, { searched: true, sources: new Map() });
    state('ERROR');
    log('[DEEPSEEK] ' + message);
  } finally {
    if (deepseek === current) {
      current.pending = false;
      updateDeepSeekControls();
    }
  }
}

function geminiCredentialError(credential, mode = 'key') {
  if (mode === 'key' && credential.startsWith('sk-')) {
    return 'O Gemini usa uma chave do Google AI Studio. Para uma chave DeepSeek, selecione DeepSeek em Provedor.';
  }
  return '';
}

$('start').onclick = async () => {
  if (provider.value === 'deepseek') return startDeepSeek();
  if (session || diagnostic) return;
  const credential = $('key').value.trim();
  const model = selectedModel();
  const mode = $('credential-mode').value;
  const webSearch = $('web-search').checked;
  const credentialError = geminiCredentialError(credential, mode);
  if (credentialError) {
    $('diagnostic-status').textContent = credentialError;
    revealWindow('settings-window', { scroll: true });
    $('settings').open = true;
    return;
  }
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
    credential, model, revisions, webSearch, agent: sessionAgent(log, refreshState, () => mode === 'key' ? current.credential : '', (result, kind) => {
      if (session === current) displayPage(current, result, kind === 'web_research');
    }), inputText: '', outputText: '',
    level: 0, processing: false, ready: false
  };
  session = current;
  $('start').disabled = true;
  $('live-diagnose').disabled = true;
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
      const error = geminiCredentialError(saved);
      if (error) {
        $('diagnostic-status').textContent = error;
        stop('[CORE] ' + error, true);
        revealWindow('settings-window', { scroll: true });
        $('settings').open = true;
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
      slot: socketSlot, getCredential: () => current.credential, model, mode, functions, webSearch, log,
      resumeSafe: () => !current.processing && !current.agent.busy && !current.playback.sources.size,
      onReady: resumed => startCapture(current, resumed),
      onMessage: (message, socket) => receive(current, message, socket),
      onRetry: () => reconnect(current),
      onStop: failure => {
        if (session === current) stop('[LIVE] Sessão encerrada · ' + failure.label, failure.code !== 1000);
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
  diagnostic.transport?.stop();
  diagnostic.key = '';
  diagnostic = undefined;
  $('start').disabled = $('live-diagnose').disabled = false;
  $('diagnostic-status').textContent = message;
  log('[DIAGNÓSTICO] ' + message);
}

$('live-diagnose').onclick = async () => {
  if (provider.value !== 'gemini' || session || diagnostic) return;
  if ($('credential-mode').value === 'token') {
    $('diagnostic-status').textContent = 'Use Chave API pessoal no diagnóstico. Um teste poderia consumir o token Live.';
    return;
  }
  const model = selectedModel();
  if (!/^[\w.-]+$/.test(model)) {
    $('diagnostic-status').textContent = 'Informe um modelo Live válido.';
    return;
  }
  const probe = diagnostic = { key: $('key').value.trim() };
  $('start').disabled = $('live-diagnose').disabled = true;
  $('diagnostic-status').textContent = 'Verificando o setup do Gemini para ' + model + '…';
  if (!probe.key) probe.key = await credentials.loadKey();
  if (diagnostic !== probe) return;
  if (!probe.key) {
    endDiagnostic('Informe uma chave API Gemini.');
    return;
  }
  const error = geminiCredentialError(probe.key);
  if (error) {
    endDiagnostic(error);
    return;
  }
  const { functions } = toolSnapshot({ canReadPages: true });
  probe.transport = new LiveTransport({
    slot: socketSlot, getCredential: () => probe.key, model, mode: 'key', functions,
    webSearch: $('web-search').checked, log, diagnostic: true,
    onReady: () => endDiagnostic('Setup confirmado para ' + model + ' com Charon. Nenhum áudio foi enviado.'),
    onMessage: () => {},
    onStop: failure => endDiagnostic(failure.label)
  });
  probe.transport.start();
};

$('stop').onclick = () => {
  if (provider.value === 'deepseek') closeDeepSeek();
  else stop();
};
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
  if (provider.value === 'deepseek') {
    if (!forceRead) await submitDeepSeek(text);
    return;
  }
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
  if (provider.value === 'deepseek') closeDeepSeek();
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
      if (provider.value === 'deepseek') closeDeepSeek();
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
