import { revealWindow } from './workspace.mjs';
import {
  batteryReceipt, browserTarget, commands, controllerId, controllerKey, controllerURL, receiptKey, receiptLifetime
} from './controller.mjs';

const get = id => document.getElementById(id);
let config;
let pendingHandoff;

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

export function controllerConfig() {
  return config?.enabled && config.commands.length ? config : undefined;
}

export function cancelControllerHandoff(ids) {
  if (!ids || (Array.isArray(ids) && ids.includes(pendingHandoff?.callId))) pendingHandoff?.remove();
}

export function prepareController(input, isAuthorized, onHandoff, callId) {
  if (pendingHandoff) return false;
  const command = commands[input.comando];
  const card = element('article', '');
  const web = browserTarget(input);
  const link = element('a', (command.sensitive ? 'Confirmar e abrir' : (web ? 'Abrir link' : 'Abrir JARVIS Controller')) + ' · ' + command.label);
  const receipt = command.id === 'battery' ? crypto.randomUUID() : null;
  link.href = web || controllerURL(input, receipt, location.href);
  if (web) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  const details = [input.valor, input.texto].filter(value => value !== undefined);
  if (details.length) card.append(element('pre', details.join('\n')));
  const cancel = element('button', 'Cancelar');
  cancel.type = 'button';

  if (web) card.append(element('p', new URL(web).hostname));

  function remove() {
    clearTimeout(timer);
    card.remove();
    if (pendingHandoff?.remove === remove) pendingHandoff = undefined;
  }

  const timer = setTimeout(remove, 60000);
  pendingHandoff = { remove, callId };
  cancel.onclick = remove;
  let launched = false;
  link.onclick = event => {
    if (launched || !isAuthorized()) {
      event.preventDefault();
      remove();
      return;
    }
    try {
      if (receipt) localStorage.setItem(receiptKey, JSON.stringify({ id: receipt, expires: Date.now() + receiptLifetime }));
    } catch {
      event.preventDefault();
      get('controller-status').textContent = 'Falha ao registrar o retorno. Verifique o armazenamento local.';
      remove();
      return;
    }
    launched = true;
    onHandoff(web ? 'browser_handed_off' : 'handed_off');
    // Keep the link attached until the browser processes its default navigation.
    setTimeout(remove, 0);
  };
  card.append(link, element('p', web
    ? 'Após a confirmação, o iOS pode abrir o app ou a página web.'
    : receipt
    ? 'O Atalhos pode abrir o Safari para devolver a porcentagem de bateria.'
    : 'A abertura depende do iOS. O resultado desta ação fica no Atalhos.'), cancel);
  get('actions').append(card);
  return true;
}

export function initController({ report, hasConflict }) {
  const master = get('controller-enabled');
  const list = get('controller-commands');
  const test = get('controller-test');
  const status = get('controller-status');
  const battery = get('controller-receipt');
  const toggles = new Map();
  let selection = [];
  let enabled = false;
  try {
    const saved = JSON.parse(localStorage.getItem(controllerKey));
    enabled = saved?.enabled === true;
    if (Array.isArray(saved?.commands)) selection = Object.keys(commands).filter(id => saved.commands.includes(id));
  } catch {
    status.textContent = 'Não foi possível carregar a seleção salva.';
  }

  function applyState() {
    const conflict = hasConflict();
    master.checked = enabled;
    for (const [id, toggle] of toggles) toggle.checked = selection.includes(id);
    master.disabled = conflict;
    test.disabled = conflict || !controllerConfig()?.commands.includes('battery');
    if (conflict) status.textContent = 'Já existe uma ferramenta personalizada chamada jarvis_controller. Exclua ou recrie com outro nome para liberar o Controller.';
  }

  function setConfig() {
    config = { id: controllerId, kind: 'controller', enabled, commands: [...selection], revision: crypto.randomUUID() };
    applyState();
  }

  function save(nextEnabled, nextSelection) {
    try {
      if (!nextEnabled || !nextSelection.includes('battery')) localStorage.removeItem(receiptKey);
      localStorage.setItem(controllerKey, JSON.stringify({ enabled: nextEnabled, commands: nextSelection }));
    } catch {
      status.textContent = 'Não foi possível salvar a configuração.';
      return false;
    }
    enabled = nextEnabled;
    selection = nextSelection;
    cancelControllerHandoff();
    status.textContent = 'Configuração salva. Inicie uma nova conversa para atualizar os comandos do Gemini.';
    setConfig();
    return true;
  }

  setConfig();
  for (const command of Object.values(commands)) {
    const card = element('article', '');
    const label = element('label', command.icon + ' ' + command.label);
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = selection.includes(command.id);
    toggles.set(command.id, toggle);
    label.prepend(toggle);
    toggle.onchange = () => {
      const next = new Set(selection);
      if (toggle.checked) next.add(command.id);
      else next.delete(command.id);
      toggle.checked = save(enabled, Object.keys(commands).filter(id => next.has(id))) ? next.has(command.id) : selection.includes(command.id);
    };
    card.append(label, element('p', command.instructions));
    list.append(card);
  }

  window.addEventListener('storage', event => {
    if (event.storageArea !== localStorage || (event.key !== controllerKey && event.key !== null)) return;
    try {
      const saved = event.key === null ? null : JSON.parse(event.newValue);
      enabled = saved?.enabled === true;
      selection = Object.keys(commands).filter(id => Array.isArray(saved?.commands) && saved.commands.includes(id));
    } catch {
      enabled = false;
      selection = [];
    }
    cancelControllerHandoff();
    setConfig();
  });

  master.onchange = () => {
    master.checked = save(master.checked, selection) ? enabled : !master.checked;
  };

  test.onclick = () => {
    const current = controllerConfig();
    if (hasConflict() || !current?.commands.includes('battery')) return;
    const onHandoff = () => report(current, { status: 'handed_off' }, undefined, true);
    if (prepareController({ comando: 'battery' }, () => controllerConfig() === current && !hasConflict(), onHandoff)) {
      report(current, { status: 'user_tap_required' }, undefined, true);
    }
  };

  const url = new URL(location.href);
  if (!url.searchParams.has('jarvis_receipt')) return applyState;
  const safeURL = new URL(location.href);
  for (const key of ['jarvis_receipt', 'outcome', 'result', 'errorMessage']) safeURL.searchParams.delete(key);
  history.replaceState(null, '', safeURL);
  revealWindow('connectors-window');
  get('connectors-panel').open = true;
  get('controller-section').open = true;
  let result;
  try {
    const pending = JSON.parse(localStorage.getItem(receiptKey));
    result = batteryReceipt(url.search, pending);
    if (result) localStorage.removeItem(receiptKey);
  } catch {
    battery.textContent = 'Não foi possível verificar o retorno do Atalhos.';
    return applyState;
  }
  if (!result) {
    battery.textContent = 'Retorno sem solicitação válida. No iPhone, tente iniciar o teste pelo Safari. A PWA instalada pode usar outro armazenamento.';
  } else if (result.status === 'success') {
    const value = 'O Atalho informou ' + result.battery + '% de bateria do iPhone.';
    battery.append(element('p', value));
    const reuse = element('button', 'Usar esse resultado na conversa');
    reuse.type = 'button';
    reuse.onclick = () => {
      revealWindow('chat-window');
      get('msg').value = value;
      get('msg').focus();
    };
    battery.append(reuse);
    report(config, { status: 'controller_result' }, undefined, true);
  } else {
    const outcomes = { cancel: 'O Atalhos informou que a consulta foi cancelada.',
      error: 'O Atalhos informou uma falha durante a consulta.',
      invalid_result: 'Formato inesperado. Faça o Atalho devolver somente um inteiro de 0 a 100.' };
    battery.textContent = outcomes[result.status];
    report(config, { status: 'controller_' + result.status }, undefined, true);
  }
  return applyState;
}
