import { liveURL, setupMessage } from './protocol.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export function safeDiagnostic(value, secrets = []) {
  let text = typeof value === 'string' ? value : '';
  for (const secret of secrets) {
    if (!secret || typeof secret !== 'string') continue;
    const encoded = new URLSearchParams({ s: secret }).toString().slice(2);
    for (const spelling of [secret, encoded, encoded.replace(/\+/g, '%20')]) {
      text = text.split(spelling).join('[oculto]');
    }
  }
  return text.replace(/\bAIza[\w-]{15,}|\bauth_tokens(?:\/|%2f)[\w.%+/-]+|\bBearer\s+[^\s,;]+/gi, '[oculto]')
    .replace(/((?:x-goog-api-key|access_token|api[_ -]?key|[?&]key)\s*["']?\s*[=:]\s*["']?)[^&\s"';,]+/gi, '$1[oculto]')
    .replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 360);
}

export function liveFailure({ code, status, reason, source = 'WS' }, secrets = []) {
  const text = safeDiagnostic(reason, secrets);
  const tag = safeDiagnostic(String(status || ''), secrets);
  const codeValue = /^\d{3,4}$/.test(String(code)) ? Number(code) : undefined;
  const quota = codeValue === 429 || tag === 'RESOURCE_EXHAUSTED' ||
    /(?:\bresource_exhausted\b|\bquota (?:has been )?exceeded\b|\brate limit (?:has been )?exceeded\b|\bexceeded your (?:current )?quota\b)/i.test(text);
  const fallback = {
    1000: 'Conexão encerrada normalmente.',
    1006: 'Conexão interrompida sem motivo informado pelo servidor.',
    1007: 'O servidor rejeitou os dados da sessão.',
    1008: 'O servidor rejeitou a sessão por política ou configuração.',
    1011: 'Erro interno do servidor.',
    503: 'Serviço temporariamente indisponível.',
    429: 'O serviço recusou a solicitação por limite de uso.'
  };
  const transient = quota || [1006, 1011, 1012, 1013, 429, 500, 502, 503, 504].includes(codeValue) ||
    ['UNAVAILABLE', 'INTERNAL', 'ABORTED'].includes(tag) || source === 'TIMEOUT';
  const invalidKey = codeValue === 401 || ['UNAUTHENTICATED', 'API_KEY_INVALID'].includes(tag) ||
    /api key (?:is )?(?:not valid|invalid|expired|leaked)|invalid api key/i.test(text);
  const modelAccessDenied = (['NOT_FOUND', 'PERMISSION_DENIED'].includes(tag) ||
    [403, 404, 1008].includes(codeValue)) &&
    /(?:\bmodel(?:s[ /]|\b).{0,95}(?:not found|not accessible|does not exist|not available|not supported for bidiGenerateContent|permission denied)|(?:do not|don't) have access to (?:this |the )?model)/i.test(text);
  return {
    code: codeValue, quota, modelAccessDenied, transient: transient && !invalidKey, invalidKey,
    label: [source, codeValue, tag].filter(Boolean).join(' ') + ' · ' + (text || fallback[codeValue] || 'O serviço não forneceu uma descrição.')
  };
}

export function retryDelay(attempt, quota, random = Math.random) {
  const base = quota ? 5000 : 1000;
  return Math.round(Math.min(30000, base * 2 ** attempt * (1 + random() * 0.25)));
}

// A closed event or CLOSED readyState is required before another socket is created in this tab.
export class SocketSlot {
  constructor(create = url => new WebSocket(url)) {
    this.create = create;
  }

  async open(url, active) {
    const deadline = Date.now() + 8000;
    while (this.socket && this.socket.readyState !== 3) {
      if (!active()) return null;
      if (Date.now() >= deadline) throw new Error('O WebSocket anterior ainda está encerrando.');
      await delay(50);
    }
    if (!active()) return null;
    this.socket = this.create(url);
    return this.socket;
  }
}

export class LiveTransport {
  constructor({ slot, getCredential, issueCredential, mode, model, functions, webSearch, log, onReady, onMessage,
    onRetry, onStop, resumeSafe = () => true, diagnostic = false, handshakeMs = 25000, random }) {
    Object.assign(this, { slot, getCredential, issueCredential, mode, model, functions, webSearch, log, onReady, onMessage,
      onRetry, onStop, resumeSafe, diagnostic, handshakeMs, random });
    this.running = false;
    this.attempt = 0;
    this.handle = '';
    this.ready = false;
  }

  start() {
    if (this.running) return;
    this.running = true;
    void this.connect();
  }

  get bufferedAmount() {
    return this.socket?.bufferedAmount ?? 0;
  }

  send(data) {
    if (this.socket?.readyState !== 1) return false;
    try {
      this.socket.send(JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  clearTimers() {
    clearTimeout(this.handshake);
    clearTimeout(this.retry);
    clearTimeout(this.rotate);
  }

  stop() {
    this.running = false;
    this.ready = false;
    this.handle = '';
    this.clearTimers();
    const socket = this.socket;
    this.socket = undefined;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
      if (socket.readyState < 2) socket.close(1000);
    }
  }

  async connect() {
    let socket;
    try {
      if (this.issueCredential && !this.handle) await this.issueCredential();
      if (!this.running) return;
      socket = await this.slot.open(liveURL(this.getCredential(), this.mode), () => this.running);
    } catch (error) {
      if (this.running) this.fail(liveFailure({ source: 'CLIENTE', reason: error.message }, [this.getCredential()]));
      return;
    }
    if (!socket || !this.running) {
      if (socket?.readyState < 2) socket.close(1000);
      return;
    }
    this.socket = socket;
    const isCurrent = () => this.running && this.socket === socket;
    const resume = this.handle;
    let failure;
    let goAway = false;
    let openedAt;
    let incoming = Promise.resolve();

    const closeFor = detail => {
      if (!isCurrent() || failure) return;
      failure = detail;
      this.ready = false;
      if (socket.readyState < 2) socket.close(1000);
    };
    this.handshake = setTimeout(() => closeFor(liveFailure({ source: 'TIMEOUT', reason: 'Sem confirmação do setup dentro do prazo.' })), this.handshakeMs);
    socket.onopen = () => {
      if (isCurrent() && !this.send(setupMessage(this.model, this.functions, this.webSearch, {
        resumeHandle: resume, resumption: !this.diagnostic
      }))) closeFor(liveFailure({ source: 'CLIENTE', reason: 'Não foi possível enviar o setup.' }));
    };
    socket.onmessage = event => {
      incoming = incoming.then(async () => {
        if (!isCurrent() || failure) return;
        const message = JSON.parse(typeof event.data === 'string' ? event.data : await event.data.text());
        if (!isCurrent() || failure) return;
        if (message.error) {
          closeFor(liveFailure({ source: 'API', code: message.error.code, status: message.error.status,
            reason: message.error.message }, [this.getCredential(), this.handle, resume]));
          return;
        }
        if (message.setupComplete !== undefined && !this.ready) {
          clearTimeout(this.handshake);
          openedAt = Date.now();
          this.ready = true;
          this.onReady(Boolean(resume));
        }
        if (!isCurrent()) return;
        if (message.sessionResumptionUpdate) {
          const update = message.sessionResumptionUpdate;
          if (update.resumable === true && typeof update.newHandle === 'string' && update.newHandle) this.handle = update.newHandle;
          else if (update.resumable === false) this.handle = '';
        }
        if (message.goAway && !goAway) {
          goAway = true;
          this.log('[LIVE] O servidor avisou que a conexão será encerrada.');
          const seconds = Number(/^([\d.]+)s$/.exec(message.goAway.timeLeft)?.[1]);
          if (Number.isFinite(seconds)) {
            this.rotate = setTimeout(() => {
              if (isCurrent() && this.handle && this.resumeSafe() && socket.readyState < 2) socket.close(1000);
            }, Math.min(120000, Math.max(0, seconds * 1000 - 750)));
          }
        }
        if (this.ready) this.onMessage(message, socket);
      }).catch(() => {
        if (isCurrent()) closeFor(liveFailure({ source: 'PROTOCOLO', reason: 'O evento do Gemini não pôde ser interpretado.' }));
      });
    };
    socket.onerror = () => {
      if (isCurrent()) this.log('[WS] Erro de transporte. O navegador não expõe o status HTTP do handshake.');
    };
    socket.onclose = event => {
      if (!isCurrent()) return;
      this.ready = false;
      this.socket = undefined;
      this.clearTimers();
      if (openedAt && Date.now() - openedAt >= 30000) this.attempt = 0;
      const close = liveFailure({ code: event.code, reason: event.reason }, [this.getCredential(), this.handle, resume]);
      this.log('[LIVE] ' + close.label);
      if (failure) this.log('[LIVE] ' + failure.label);
      this.fail(failure || close, goAway);
    };
  }

  fail(failure, goAway = false) {
    if (!this.diagnostic && (this.mode === 'key' || this.issueCredential) && this.model === 'gemini-4-live' &&
        !failure.invalidKey && (failure.quota || failure.modelAccessDenied)) {
      const previous = this.model;
      this.model = 'gemini-3.8-live';
      this.handle = '';
      this.attempt = 0;
      this.log('[LIVE] ' + previous + ' → ' + this.model + ' · ' +
        (failure.quota ? 'Limite de uso confirmado.' : 'Acesso ao modelo recusado.'));
      this.onRetry(this.model);
      this.retry = setTimeout(() => { if (this.running) void this.connect(); }, retryDelay(0, failure.quota, this.random));
      return;
    }
    const canRetry = !this.diagnostic && !failure.invalidKey && (this.mode === 'key' || this.issueCredential || this.handle) &&
      (failure.transient || goAway) && this.attempt < 4;
    if (!canRetry) {
      this.stop();
      this.onStop(failure);
      return;
    }
    const wait = retryDelay(this.attempt++, failure.quota, this.random);
    this.log('[LIVE] Nova tentativa ' + this.attempt + '/4 em ' + (wait / 1000).toFixed(1) + ' s.');
    this.onRetry();
    this.retry = setTimeout(() => { if (this.running) void this.connect(); }, wait);
  }
}
