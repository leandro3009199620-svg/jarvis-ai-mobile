import { brokerSettings } from './broker.mjs';

const database = 'jarvis-gemini-credentials';
const store = 'vault';
const algorithm = 'AES-GCM';

function openVault() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Armazenamento bloqueado por outra aba.'));
  });
}

async function access(mode, operation, suffix = '') {
  const db = await openVault();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const records = transaction.objectStore(store);
      // Namespace the record by installation path. Browser security still uses the origin.
      const id = new URL('../', import.meta.url).pathname + suffix;
      const request = operation(records, id);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error || request.error);
    });
  } finally {
    db.close();
  }
}

export async function sealCredential(credential) {
  const key = await crypto.subtle.generateKey({ name: algorithm, length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: algorithm, iv }, key, new TextEncoder().encode(credential));
  return { key, iv, ciphertext };
}

export async function unsealCredential(record) {
  if (!record) return '';
  const clear = await crypto.subtle.decrypt({ name: algorithm, iv: record.iv }, record.key, record.ciphertext);
  return new TextDecoder().decode(clear);
}

export function initCredentials() {
  const get = id => document.getElementById(id);
  const input = get('key');
  const mode = get('credential-mode');
  const save = get('credential-save');
  const forget = get('credential-forget');
  const status = get('credential-status');
  const available = Boolean(globalThis.indexedDB && globalThis.crypto?.subtle);
  let busy = false;
  const saved = { key: false, broker: false };
  const address = get('broker-url');
  const readRecord = kind => access('readonly', (records, id) => records.get(id), kind === 'broker' ? '#broker' : '');

  function render() {
    const kind = mode.value;
    get('broker-settings').hidden = kind !== 'broker';
    get('credential-label').textContent = kind === 'broker' ? 'Código de acesso do servidor' : 'Chave API ou token Gemini';
    input.placeholder = saved[kind] ? (kind === 'key' ? 'Chave salva neste aparelho' : 'Acesso salvo neste aparelho') : {
      key: 'Sua chave API', token: 'Seu token temporário', broker: 'Código privado do servidor'
    }[kind];
    save.disabled = !available || kind === 'token' || busy;
    forget.disabled = !available || !saved[kind === 'broker' ? 'broker' : 'key'] || busy;
    save.textContent = kind === 'broker' ? 'Salvar acesso neste iPhone' : 'Salvar chave neste iPhone';
    forget.textContent = kind === 'broker' ? 'Apagar acesso salvo' : 'Apagar chave salva';
  }

  async function update(operation, message, failure) {
    if (busy) return;
    busy = true;
    render();
    try {
      await operation();
      status.textContent = message;
    } catch {
      status.textContent = failure;
    } finally {
      busy = false;
      render();
    }
  }

  mode.addEventListener('change', () => {
    input.value = '';
    status.textContent = '';
    render();
  });

  save.onclick = () => {
    const kind = mode.value;
    const value = input.value.trim();
    const broker = kind === 'broker' ? brokerSettings(address.value.trim(), value) : undefined;
    if (kind === 'broker' && !broker) {
      status.textContent = 'Informe o endereço HTTPS /live-token e o código de acesso.';
      return;
    }
    if (kind === 'token' || !value || value.length > 256) {
      status.textContent = 'Digite uma credencial válida para salvar.';
      return;
    }
    if (kind === 'key' && value.startsWith('sk-')) {
      status.textContent = 'Chave incompatível com o Gemini. Use uma chave API do Google AI Studio.';
      return;
    }
    void update(async () => {
      const record = await sealCredential(broker ? JSON.stringify(broker) : value);
      await access('readwrite', (records, id) => records.put(record, id), broker ? '#broker' : '');
      saved[kind] = true;
      if (input.value.trim() === value) input.value = '';
    }, kind === 'broker' ? 'Acesso salvo nesta instalação.' : 'Chave salva nesta instalação.',
    'Não foi possível salvar a credencial.');
  };

  forget.onclick = () => {
    const kind = mode.value === 'broker' ? 'broker' : 'key';
    void update(async () => {
      await access('readwrite', (records, id) => records.delete(id), kind === 'broker' ? '#broker' : '');
      saved[kind] = false;
      if (mode.value === kind) input.value = '';
    }, kind === 'key' ? 'Chave apagada deste navegador. Encerre qualquer conversa que ainda esteja usando a chave.' :
      'Acesso apagado deste navegador. Encerre qualquer conversa que ainda esteja usando-o.',
    'Não foi possível apagar a credencial.');
  };

  render();
  if (available) {
    void update(async () => {
      const [key, broker] = await Promise.all([readRecord('key'), readRecord('broker')]);
      saved.key = Boolean(key);
      saved.broker = Boolean(broker);
      if (broker && !key && mode.value === 'key' && !input.value) mode.value = 'broker';
    }, '', 'Armazenamento local indisponível.');
  } else {
    status.textContent = 'Este navegador não oferece armazenamento local protegido para a chave.';
  }

  return {
    get hasSavedKey() { return saved.key; },
    get hasSavedBroker() { return saved.broker; },
    async loadBroker() {
      if (!available) return null;
      try {
        const data = JSON.parse(await unsealCredential(await readRecord('broker')));
        return brokerSettings(data.address, data.code);
      } catch { return null; }
    },
    async loadKey() {
      if (!available) return '';
      try {
        return await unsealCredential(await readRecord('key'));
      } catch {
        status.textContent = 'Não foi possível recuperar a chave salva. Digite a chave novamente.';
        return '';
      }
    }
  };
}
