import { googleQuery, pageArguments, pageFromMessage, pageReaderTool, searchArguments, searchTool } from './page-reader.mjs';
import { commandTool, controllerArgs, webAddress } from './controller.mjs';

const validName = /^[a-z][a-z0-9_]{0,39}$/;
const reserved = new Set(['constructor', 'prototype', '__proto__']);
export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export function endpoint(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Use uma URL HTTPS sem usuário, senha, consulta ou fragmento.');
  }
  return url;
}

export function validateConnector(config) {
  if (!validName.test(config.id) || reserved.has(config.id)) throw new Error('Use um identificador com 1 a 40 letras minúsculas, números ou sublinhados, começando com letra.');
  if (!config.description || config.description.length > 240) throw new Error('Informe uma descrição de até 240 caracteres.');
  if (config.kind === 'app_link') {
    const target = webAddress(config.target);
    if (!target) throw new Error('Cole um link público HTTPS oficial do aplicativo.');
    return { ...config, target };
  }
  if (config.kind === 'shortcut') {
    if (!config.target || config.target.length > 120) throw new Error('Informe o nome exato do Atalho.');
    return config;
  }
  if (config.kind !== 'webhook' || !methods.includes(config.method)) throw new Error('Tipo ou método inválido.');
  endpoint(config.target);
  if (config.authHeader && !/^(authorization|x-[a-z0-9-]{1,50})$/i.test(config.authHeader)) throw new Error('Cabeçalho permitido: Authorization ou X-…');
  if (config.authHeader && /^x-(http-method|method|original|rewrite|forwarded|real-ip|host|n8n-api-key)/i.test(config.authHeader)) throw new Error('Cabeçalho reservado.');
  if (!Array.isArray(config.parameters) || config.parameters.length > 12 || new Set(config.parameters).size !== config.parameters.length ||
      config.parameters.some(name => !validName.test(name) || reserved.has(name))) throw new Error('Use até 12 parâmetros distintos com identificadores válidos.');
  return config;
}

export function shortcutURL(name) {
  return 'shortcuts://run-shortcut?name=' + encodeURIComponent(name);
}

export function declarations(configs) {
  return configs.filter(config => config.enabled).map(config => config.kind === 'controller' ? commandTool(config) : ({
    name: config.id,
    description: config.description + (
      config.kind === 'shortcut' ? ' Prepara abertura manual no app Atalhos.' :
      config.kind === 'app_link' ? ' Prepara o link oficial cadastrado. Exige toque e o iOS decide onde abrir.' : ''
    ),
    ...((config.kind === 'webhook' || config.kind === 'page_reader' || config.kind === 'web_research') && config.parameters.length ? {
      parameters: {
        type: 'OBJECT',
        properties: Object.fromEntries(config.parameters.map(name => [name, { type: 'STRING' }])),
        required: config.parameters
      }
    } : {})
  }));
}

function validatedArgs(config, args = {}) {
  if (config.kind === 'controller') return controllerArgs(config, args);
  if (config.kind === 'web_research') return searchArguments(args);
  if (config.kind === 'page_reader') return args && typeof args === 'object' && !Array.isArray(args) ? pageArguments(args) : null;
  const names = config.kind === 'webhook' ? config.parameters : [];
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length !== names.length ||
      !names.every(name => Object.hasOwn(args, name) && typeof args[name] === 'string' && args[name].length <= 500)) {
    return null;
  }
  return Object.fromEntries(names.map(name => [name, args[name]]));
}

export async function executeWebhook(config, args, secret, signal, fetchRequest = fetch) {
  const url = endpoint(config.target);
  const headers = new Headers({ Accept: 'application/json' });
  if (config.authHeader) {
    if (!secret) return { status: 'auth_required' };
    headers.set(config.authHeader, secret);
  }
  const options = { method: config.method, headers, signal, credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' };
  if (config.method === 'GET') {
    url.search = new URLSearchParams(args);
  } else {
    headers.set('Content-Type', 'application/json');
    options.body = JSON.stringify(args);
  }
  const response = await fetchRequest(url, options);
  const httpStatus = response.status;
  const result = { status: response.ok ? 'http_success' : 'http_error', httpStatus };
  if (!response.ok || !config.shareResult || !response.headers.get('content-type')?.includes('application/json') || !response.body) {
    await response.body?.cancel();
    return result;
  }

  // Read only a bounded JSON response. Only the explicitly supported field leaves this app.
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 8192) {
      await reader.cancel();
      return { ...result, resultStatus: 'too_large' };
    }
    body += decoder.decode(value, { stream: true });
  }
  try {
    const data = JSON.parse(body + decoder.decode());
    if (typeof data?.message === 'string') {
      result.untrustedMessage = (secret ? data.message.split(secret).join('[omitido]') : data.message).slice(0, 600);
    }
  } catch {
    result.resultStatus = 'invalid_json';
  }
  return result;
}

export class Agent {
  constructor({ lookup, inspect, readPage, searchWeb, secret, approve, handoff, report, execute = executeWebhook, timeout = 20000 }) {
    Object.assign(this, { lookup, inspect, readPage, searchWeb, secret, approve, handoff, report, execute, timeout });
    this.active = new Map();
    this.seen = new Set();
    this.externalDataReceived = false;
  }

  get busy() {
    return this.active.size > 0;
  }

  cancel(ids = this.active.keys(), reason = 'local') {
    if (!Array.isArray(ids) && reason === 'server') return;
    for (const id of ids) this.active.get(id)?.abort(reason);
  }

  async handle(calls, advertised) {
    if (!Array.isArray(calls)) return [];
    const responses = [];
    for (const [index, call] of calls.entries()) {
      if (typeof call?.id !== 'string' || !call.id || typeof call.name !== 'string' || this.seen.has(call.id)) continue;
      if (this.seen.size >= 2000 || index >= 12 || this.active.size >= 12) {
        responses.push({ id: call.id, name: call.name, response: { status: 'session_limit' } });
        continue;
      }
      this.seen.add(call.id);
      responses.push(this.run(call, advertised));
    }
    return (await Promise.all(responses)).filter(Boolean);
  }

  async run({ id, name, args }, advertised) {
    const config = this.lookup(name);
    if (!config?.enabled || advertised.get(name) !== config.revision) return { id, name, response: { status: 'not_authorized' } };
    let input = validatedArgs(config, args);
    const legacySearch = config.kind === 'controller' && input &&
      (input.comando === 'web_search' ? input.valor : input.comando === 'web_open' ? googleQuery(input.valor) : null);
    const legacyPage = config.kind === 'controller' && input?.comando === 'web_open' && !legacySearch;
    if (legacySearch) input = searchArguments({ query: legacySearch });
    if (legacyPage) input = pageFromMessage(input.valor, { force: true })?.args;
    const operationConfig = legacySearch ? searchTool : legacyPage ? pageReaderTool : config;
    if (!input) return { id, name, response: { status: 'invalid_arguments' } };
    const controller = new AbortController();
    const { signal } = controller;
    this.active.set(id, controller);
    const start = performance.now();
    this.report(operationConfig, { status: 'started' });
    let response;
    const timer = setTimeout(() => controller.abort('timeout'), ['page_reader', 'web_research'].includes(operationConfig.kind) ? 45000 : this.timeout);
    try {
      const operation = async () => {
        if (operationConfig.kind === 'web_research') return this.searchWeb(input, signal);
        if (config.kind === 'device_status') return this.inspect();
        if (['shortcut', 'controller', 'app_link', 'local_camera', 'local_file'].includes(operationConfig.kind)) {
          return { status: this.handoff(config, input, id) ? 'user_tap_required' : 'shortcut_already_pending' };
        }
        if ((operationConfig.kind === 'page_reader' || this.externalDataReceived || config.confirm || config.method !== 'GET' || config.shareResult) && !await this.approve(operationConfig, input, signal)) {
          return { status: 'declined' };
        }
        if (signal.aborted || this.lookup(name) !== config) return { status: 'not_authorized' };
        if (operationConfig.kind === 'page_reader') return this.readPage(input, signal);
        return this.execute(config, input, this.secret(config), signal);
      };
      const aborted = new Promise(resolve => signal.addEventListener('abort', () => resolve({
        status: signal.reason === 'timeout' ? 'timeout' : 'cancelled'
      }), { once: true }));
      response = await Promise.race([aborted, operation()]);
    } catch {
      response = { status: 'network_or_cors_error' };
    } finally {
      clearTimeout(timer);
      this.active.delete(id);
    }
    if (response.untrustedMessage) this.externalDataReceived = true;
    this.report(operationConfig, response, Math.round(performance.now() - start));
    const { grounding, diagnostic, ...toolResult } = response;
    if (signal.reason !== 'server') return { id, name, response: toolResult };
    return null;
  }
}
