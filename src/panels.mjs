import { revealWindow } from './workspace.mjs';
import { pageReaderTool, readPublicPage, searchPublicWeb, searchTool } from './page-reader.mjs';
import { Agent, declarations, executeWebhook, shortcutURL, validateConnector } from './agent.mjs';
import { cameraAvailable, cameraTool, initCamera } from './camera.mjs';
import { deviceSnapshot, deviceTools, initDevice } from './device.mjs';
import { Memory } from './memory.mjs';
import { controllerId } from './controller.mjs';
import { cancelControllerHandoff, controllerConfig, initController, prepareController } from './controller-panel.mjs';

export const $ = id => document.getElementById(id);
const storage = localStorage;
const connectors = new Memory(storage, 'jarvis-connectors', 24);
const memories = new Memory(storage, 'jarvis-memory', 150);
const operations = new Memory(storage, 'jarvis-operations', 80);
const credentials = new Map();
const configs = new Map();
const status = new Map();
const testing = new Map();
const pending = new Map();
let editingMemory;
let editingConnector;
let activeAgent;
let panelReport;
let refreshController;
let openCamera;
let device;
let readDevice;

function lookup(name) {
  if (configs.has(name)) return configs.get(name);
  if (name === searchTool.id) return searchTool;
  if (name === pageReaderTool.id) return pageReaderTool;
  if (name === controllerId) return controllerConfig();
  if (name === cameraTool.id && cameraAvailable()) return cameraTool;
  return deviceTools.find(tool => tool.id === name);
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, action) {
  const node = element('button', text);
  node.type = 'button';
  node.onclick = action;
  return node;
}

function announce(id, operation) {
  try {
    operation();
  } catch (error) {
    $(id).textContent = error instanceof DOMException ? 'Falha no armazenamento local.' : error.message;
  }
}

const messages = {
  started: 'Ferramenta selecionada',
  web_researched: 'Pesquisa retornou conteúdo',
  search_unverified: 'Pesquisa sem conteúdo verificável',
  search_key_required: 'Pesquisa requer chave com acesso ao Google Search',
  page_read: 'Leitura da página confirmada pelo Gemini',
  page_unreadable: 'Não foi possível verificar o conteúdo da página',
  page_paywall: 'Página protegida por paywall',
  page_key_required: 'Chave Gemini sem acesso ao serviço de leitura',
  page_unavailable: 'Serviço de leitura indisponível',
  search_unavailable: 'Serviço de pesquisa indisponível',
  search_service_error: 'Falha no serviço de pesquisa',
  page_service_error: 'Serviço de leitura indisponível',
  page_quota: 'Limite de leitura atingido (HTTP 429)',
  search_quota: 'Limite de pesquisa atingido (HTTP 429)',
  http_success: 'Resposta recebida',
  http_error: 'Falha HTTP',
  timeout: 'Tempo limite. Verifique o serviço antes de repetir.',
  cancelled: 'Cancelada localmente',
  declined: 'Recusada',
  auth_required: 'Credencial da sessão necessária',
  network_or_cors_error: 'Falha de rede ou CORS',
  user_tap_required: 'Aguardando confirmação por toque',
  shortcut_already_pending: 'O link já aguarda toque',
  handed_off: 'Abertura solicitada ao iOS',
  app_link_handed_off: 'Abertura do link solicitada ao iOS',
  camera_requested: 'Usuário solicitou acesso à câmera local',
  file_requested: 'Usuário abriu o seletor de arquivos',
  device_status_read: 'Estado local consultado',
  browser_handed_off: 'Abertura solicitada ao navegador',
  not_authorized: 'Sem autorização',
  invalid_arguments: 'Parâmetros inválidos',
  controller_result: 'Retorno de bateria recebido do Atalhos',
  controller_cancel: 'Atalhos informou cancelamento',
  controller_error: 'Atalhos informou falha',
  controller_invalid_result: 'Retorno do Atalhos em formato inválido'
};

function approve(config, args, signal, test = false) {
  return new Promise(resolve => {
    if (signal.aborted) return resolve(false);
    const card = element('article');
    const reading = config.kind === 'page_reader';
    const action = reading ? 'Ler página agora' : test ? 'Testar e executar' : 'Autorizar execução';
    card.append(element('strong', action + ' · ' + config.id));
    if (reading) {
      card.append(element('p', 'Somente este endereço público e a pergunta serão enviados ao Gemini.'));
      card.append(element('pre', args.url));
      card.append(element('p', args.question));
    } else {
      card.append(element('p', config.method + ' · ' + new URL(config.target).origin));
      card.append(element('pre', JSON.stringify(args, null, 2)));
    }
    if (config.shareResult && !test) card.append(element('p', 'O campo message da resposta será enviado ao Gemini.'));
    function finish(approved) {
      signal.removeEventListener('abort', cancel);
      card.remove();
      resolve(approved);
    }
    const cancel = () => finish(false);
    signal.addEventListener('abort', cancel, { once: true });
    card.append(button(action, () => finish(true)), button('Cancelar', cancel));
    $('actions').append(card);
  });
}

function handoff(config, report, test = false, callId) {
  if (pending.has(config.id)) return false;
  const camera = config.kind === 'local_camera';
  const file = config.kind === 'local_file';
  const direct = config.kind === 'app_link';
  const card = element('article');
  const link = camera ? button('Permitir e abrir câmera', null) : file ? button('Escolher arquivo', null) : element('a', direct ? 'Confirmar e abrir · ' + config.id : 'Abrir Atalho: ' + config.target);
  if (!camera && !file) link.href = direct ? config.target : shortcutURL(config.target);
  if (direct) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    card.append(element('p', config.target));
  }
  function remove() {
    clearTimeout(timer);
    if (pending.get(config.id)?.remove === remove) pending.delete(config.id);
    card.remove();
  }
  const timer = setTimeout(remove, 60000);
  pending.set(config.id, { remove, callId });
  let launched = false;
  link.onclick = event => {
    if (launched || lookup(config.id) !== config) {
      event.preventDefault();
      remove();
      return;
    }
    launched = true;
    report(config, { status: camera ? 'camera_requested' : file ? 'file_requested' : direct ? 'app_link_handed_off' : 'handed_off' }, undefined, test);
    if (camera) openCamera();
    if (file) device.choose();
    setTimeout(remove, 0);
  };
  card.append(link, element('p', camera ? 'A imagem ficará neste aparelho.' : file ? 'Escolha o arquivo no seletor do iPhone.' : direct
    ? 'O iOS decide se o link abre o aplicativo ou a página web.'
    : 'O iOS pode pedir confirmação. O resultado do Atalho não retorna ao JARVIS.'), button('Cancelar', remove));
  $('actions').append(card);
  return true;
}

function renderOperations() {
  const view = $('operation-history');
  view.replaceChildren();
  for (const { date, message } of operations.list()) {
    view.append(element('p', new Date(date).toLocaleString('pt-BR') + ' · ' + message));
  }
}

export function sessionAgent(log, updateState, getKey = () => '', onPageResult = () => {}) {
  const report = (config, result, duration, test = false) => {
    const label = config.kind === 'controller' ? 'iOS' : config.kind === 'shortcut' ? 'ATALHOS' : config.kind === 'app_link' ? 'LINK' : config.kind === 'local_camera' ? 'CÂMERA' : config.kind === 'local_file' ? 'ARQUIVOS' : config.kind === 'device_status' ? 'APARELHO' : 'HTTPS';
    const message = messages[result.status] ?? 'Operação encerrada';
    const http = result.httpStatus ? ' · HTTP ' + result.httpStatus : '';
    const elapsed = duration === undefined ? '' : ' · ' + duration + ' ms';
    const entry = '[' + label + '] ' + config.id + ' · ' + message + http + elapsed;
    log(result.diagnostic ? entry + ' · ' + result.diagnostic : entry);
    if (result.status !== 'started') {
      try {
        operations.save({ id: crypto.randomUUID(), date: new Date().toISOString(), message: entry });
        renderOperations();
      } catch {
        log('[MEMÓRIA] Histórico local indisponível');
      }
    }
    if (configs.get(config.id) === config) {
      const previous = status.get(config.id);
      const verified = config.kind === 'webhook' && config.enabled &&
        (result.status === 'http_success' || (!test && previous?.verified && !['http_error', 'auth_required', 'network_or_cors_error', 'timeout'].includes(result.status)));
      status.set(config.id, {
        ...previous, verified,
        [test ? 'test' : 'last']: new Date().toLocaleTimeString('pt-BR') + ' · ' + message + http + elapsed
      });
      renderConnectors(report);
    }
    if (['page_reader', 'web_research'].includes(config.kind)) onPageResult(result, config.kind);
    updateState();
    device?.render();
  };
  panelReport = report;
  renderConnectors(report);
  activeAgent = new Agent({
    lookup,
    readPage: (input, signal) => {
      onPageResult({ status: 'page_fetching' });
      return readPublicPage(input, getKey(), signal);
    },
    searchWeb: (input, signal) => searchPublicWeb(input, getKey(), signal),
    inspect: () => ({ status: 'device_status_read', ...readDevice() }),
    secret: config => credentials.get(config.id),
    approve,
    handoff: (config, input, callId) => config.kind === 'controller'
      ? prepareController(input, () => lookup(config.id) === config, status => report(config, { status }), callId)
      : handoff(config, report, false, callId),
    report
  });
  return activeAgent;
}

export function cancelActions(ids) {
  activeAgent?.cancel(ids, 'server');
  cancelControllerHandoff(ids);
  if (Array.isArray(ids)) for (const { callId, remove } of pending.values()) if (ids.includes(callId)) remove();
}

export function endActions() {
  activeAgent?.cancel();
  cancelControllerHandoff();
  for (const { remove } of pending.values()) remove();
}

export function toolSnapshot({ canReadPages = false } = {}) {
  const registered = [...configs.values()].filter(config => config.enabled);
  if (lookup(controllerId)?.kind === 'controller') registered.push(controllerConfig());
  if (lookup(cameraTool.id) === cameraTool) registered.push(cameraTool);
  if (canReadPages) registered.push(...[pageReaderTool, searchTool].filter(tool => lookup(tool.id) === tool));
  registered.push(...deviceTools.filter(tool => lookup(tool.id) === tool));
  return { functions: declarations(registered), revisions: new Map(registered.map(config => [config.id, config.revision])) };
}

function renderConnectors(report) {
  const list = $('connector-list');
  list.replaceChildren();
  refreshController?.();
  for (const config of configs.values()) {
    const state = status.get(config.id);
    const card = element('article');
    card.append(element('strong', (config.kind === 'shortcut' ? '⌘ ' : '↗ ') + config.id));
    card.append(element('p', config.description));
    const connection = !config.enabled ? 'Desconectado' : state?.verified ? 'Conectado · resposta HTTPS confirmada nesta página' :
      config.kind !== 'webhook' ? 'Habilitado · abertura depende do iOS' : 'Habilitado · conectividade pendente';
    card.append(element('p', connection + ' · ' + (config.kind !== 'webhook' ? 'Permissão: toque no link, com abertura gerenciada pelo iOS.' :
      'Permissão: acesso HTTPS' + (config.authHeader ? ' com credencial da sessão.' : '.'))));
    if (state?.test) card.append(element('p', 'Teste · ' + state.test));
    if (state?.last) card.append(element('p', 'Última operação · ' + state.last));
    const controls = element('div');
    controls.className = 'panel-controls';
    controls.append(button('Editar', () => editConnector(config)));
    controls.append(button(config.enabled ? 'Desconectar' : 'Habilitar', () => announce('connector-status', () => {
      const secret = credentials.get(config.id);
      replaceConnector({ ...config, enabled: !config.enabled }, report);
      if (!config.enabled && secret) credentials.set(config.id, secret);
    })));
    controls.append(button('Testar', () => void testConnector(config, report)));
    controls.append(button('Excluir', () => announce('connector-status', () => {
      if (!window.confirm('Excluir este conector?')) return;
      connectors.remove(config.id);
      configs.delete(config.id);
      invalidate(config.id);
      if (editingConnector === config.id) resetConnectorForm();
      renderConnectors(report);
    })));
    card.append(controls);
    list.append(card);
  }
}

async function testConnector(config, report) {
  if (!config.enabled || configs.get(config.id) !== config || testing.has(config.id)) return;
  if (config.kind !== 'webhook') {
    if (handoff(config, report, true)) report(config, { status: 'user_tap_required' }, undefined, true);
    return;
  }
  const args = Object.fromEntries(config.parameters.map(name => [name, '']));
  for (const name of config.parameters) {
    const value = window.prompt('Valor de teste para ' + name, '');
    if (value === null || value.length > 500) return;
    args[name] = value;
  }
  const controller = new AbortController();
  testing.set(config.id, controller);
  const timer = setTimeout(() => controller.abort('timeout'), 20000);
  const start = performance.now();
  let result;
  try {
    if (!await approve(config, args, controller.signal, true)) {
      result = { status: 'declined' };
    } else if (!controller.signal.aborted && configs.get(config.id) === config) {
      report(config, { status: 'started' }, undefined, true);
      result = await executeWebhook({ ...config, shareResult: false }, args, credentials.get(config.id), controller.signal);
    }
  } catch {
    result = { status: 'network_or_cors_error' };
  } finally {
    clearTimeout(timer);
    if (testing.get(config.id) === controller) testing.delete(config.id);
  }
  if (controller.signal.aborted) result = { status: controller.signal.reason === 'timeout' ? 'timeout' : 'cancelled' };
  if (result) report(config, result, Math.round(performance.now() - start), true);
}

function invalidate(id) {
  credentials.delete(id);
  status.delete(id);
  testing.get(id)?.abort();
  testing.delete(id);
  pending.get(id)?.remove();
  // Cancels outstanding approvals and requests before a revoked configuration can be reused.
  activeAgent?.cancel();
}

function replaceConnector(config, report) {
  if (!configs.has(config.id) && configs.size >= 24) throw new Error('Limite de 24 conectores.');
  config = { ...validateConnector(config), revision: crypto.randomUUID() };
  connectors.save(config);
  configs.set(config.id, config);
  invalidate(config.id);
  renderConnectors(report);
  $('connector-status').textContent = 'Salvo. Reinicie a conversa para atualizar as ferramentas do Gemini.';
}

function editConnector(config) {
  const form = $('connector-form');
  editingConnector = config.id;
  $('connector-editor').open = true;
  form.elements.namedItem('toolId').value = config.id;
  form.elements.namedItem('toolId').readOnly = true;
  for (const name of ['kind', 'description', 'target', 'method', 'authHeader']) {
    form.elements.namedItem(name).value = config[name] || (name === 'method' ? 'GET' : '');
  }
  form.elements.namedItem('parameters').value = config.parameters?.join(', ') ?? '';
  form.elements.namedItem('confirm').checked = config.confirm;
  form.elements.namedItem('shareResult').checked = config.shareResult;
  form.elements.namedItem('secret').value = '';
  form.elements.namedItem('kind').dispatchEvent(new Event('change'));
  form.elements.namedItem('description').focus();
}

function resetConnectorForm() {
  const form = $('connector-form');
  form.reset();
  form.elements.namedItem('toolId').readOnly = false;
  editingConnector = undefined;
  form.elements.namedItem('kind').dispatchEvent(new Event('change'));
}

function looksSensitive(text) {
  return /bearer\s|token|senha|password|api.?key|AIza[\w-]{20,}|-----BEGIN |https?:\/\/\S*\?/i.test(text);
}

export function recordTranscript(who, text, secrets = []) {
  if (!$('retain-history').checked) return;
  announce('memory-status', () => {
    for (const secret of [...secrets, ...credentials.values()]) {
      if (secret) text = text.split(secret).join('[omitido]');
    }
    // Never persist recognizable credentials pasted or dictated into a conversation.
    if (looksSensitive(text)) return;
    memories.save({ id: crypto.randomUUID(), category: 'Conversa', title: who, text: text.slice(0, 2000), date: new Date().toISOString() });
    renderMemories();
  });
}

function renderMemories() {
  const query = $('memory-search').value.toLocaleLowerCase('pt-BR');
  const list = $('memory-list');
  const records = memories.list();
  list.replaceChildren();
  for (const record of records.filter(entry => [entry.category, entry.title, entry.text].join(' ').toLocaleLowerCase('pt-BR').includes(query))) {
    const card = element('article');
    card.append(element('strong', record.category + ' · ' + record.title));
    card.append(element('p', record.text));
    card.append(button('Editar', () => {
      const form = $('memory-form');
      editingMemory = record.id;
      for (const name of ['category', 'title', 'text']) form.elements.namedItem(name).value = record[name];
      form.elements.namedItem('title').focus();
    }), button('Excluir', () => announce('memory-status', () => {
      memories.remove(record.id);
      if (editingMemory === record.id) resetMemoryForm();
      renderMemories();
    })), button('Usar na conversa', () => {
      revealWindow('chat-window');
      $('msg').value = 'Use esta memória local como contexto: ' + record.title + ' — ' + record.text;
      $('msg').focus();
    }));
    list.append(card);
  }
}

function resetMemoryForm() {
  editingMemory = undefined;
  $('memory-form').reset();
}

export function initPanels(log, updateState, connection) {
  announce('connector-status', () => {
    for (const config of connectors.list()) configs.set(config.id, validateConnector(config));
  });
  readDevice = () => deviceSnapshot(connection());
  device = initDevice(log, readDevice);
  openCamera = initCamera(log, device.render);
  sessionAgent(log, updateState);
  refreshController = initController({ report: (...args) => panelReport(...args), hasConflict: () => configs.has(controllerId) });
  try {
    renderOperations();
  } catch {
    log('[MEMÓRIA] Histórico local indisponível');
  }
  $('operation-clear').onclick = () => {
    if (!window.confirm('Apagar o histórico de ferramentas?')) return;
    try {
      operations.clear();
      renderOperations();
    } catch {
      log('[MEMÓRIA] Não foi possível apagar o histórico');
    }
  };
  const form = $('connector-form');
  const kind = form.elements.namedItem('kind');
  kind.onchange = () => { $('http-fields').hidden = kind.value !== 'webhook'; };
  kind.onchange();
  $('n8n-setup').onclick = () => {
    resetConnectorForm();
    kind.value = 'webhook';
    kind.onchange();
    $('connector-editor').open = true;
    form.elements.namedItem('toolId').focus();
  };
  $('connector-reset').onclick = resetConnectorForm;
  form.onsubmit = event => {
    event.preventDefault();
    announce('connector-status', () => {
      const data = new FormData(form);
      const id = data.get('toolId').trim();
      if (!editingConnector && ([controllerId, cameraTool.id, pageReaderTool.id, searchTool.id].includes(id) || deviceTools.some(tool => tool.id === id))) throw new Error('Identificador reservado para uma ferramenta do JARVIS.');
      if (!editingConnector && configs.has(id)) throw new Error('Este identificador já está cadastrado.');
      const value = data.get('secret').trim();
      const authHeader = data.get('authHeader').trim();
      if (kind.value === 'webhook' && value && !authHeader) throw new Error('Informe o cabeçalho da credencial.');
      const config = {
        id, kind: kind.value, description: data.get('description').trim(), target: data.get('target').trim(),
        enabled: configs.get(id)?.enabled ?? false,
        ...(kind.value === 'webhook' ? {
          method: data.get('method'), authHeader,
          parameters: data.get('parameters').split(',').map(name => name.trim()).filter(Boolean),
          confirm: data.has('confirm'), shareResult: data.has('shareResult')
        } : {})
      };
      // Use the same report callback for manual testing and session operations.
      replaceConnector(config, panelReport);
      if (kind.value === 'webhook' && value) credentials.set(id, value);
      resetConnectorForm();
    });
  };

  $('memory-search').oninput = () => announce('memory-status', renderMemories);
  $('memory-reset').onclick = resetMemoryForm;
  $('memory-form').onsubmit = event => {
    event.preventDefault();
    announce('memory-status', () => {
      const data = new FormData(event.target);
      const record = Object.fromEntries(data);
      if (!record.title.trim() || !record.text.trim()) throw new Error('Preencha o título e o conteúdo.');
      const content = record.title + ' ' + record.text;
      const secrets = [$('key').value.trim(), ...credentials.values()];
      if (looksSensitive(content) || secrets.some(secret => secret && content.includes(secret))) {
        throw new Error('Remova possíveis credenciais ou URLs com parâmetros antes de salvar.');
      }
      memories.save({ ...record, id: editingMemory ?? crypto.randomUUID(), date: new Date().toISOString() });
      resetMemoryForm();
      renderMemories();
    });
  };
  $('memory-clear').onclick = () => announce('memory-status', () => {
    if (window.confirm('Excluir todas as memórias e conversas guardadas?')) {
      memories.clear();
      resetMemoryForm();
      renderMemories();
    }
  });
  $('memory-export').onclick = () => announce('memory-status', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(memories.list(), null, 2)], { type: 'application/json' }));
    const link = element('a');
    link.href = url;
    link.download = 'jarvis-memoria.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  announce('memory-status', renderMemories);
}

export function refreshDevicePanel() {
  device?.render();
}
