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

async function access(mode, operation) {
  const db = await openVault();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const records = transaction.objectStore(store);
      // Namespace the record by installation path. Browser security still uses the origin.
      const id = new URL('../', import.meta.url).pathname;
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
  let saved = false;

  const readRecord = () => access('readonly', (records, id) => records.get(id));

  function render() {
    const apiKey = mode.value === 'key';
    input.placeholder = apiKey ? (saved ? 'Chave salva neste aparelho' : 'Sua chave API') : 'Seu token temporário';
    save.disabled = !available || !apiKey || busy;
    forget.disabled = !available || !saved || busy;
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
    render();
  });

  save.onclick = () => {
    if (get('ai-provider').value !== 'gemini') return;
    const value = input.value.trim();
    if (mode.value !== 'key' || !value || value.length > 256) {
      status.textContent = 'Digite uma chave de API válida para salvar.';
      return;
    }
    if (value.startsWith('sk-')) {
      status.textContent = 'Esta chave não pode ser salva no Gemini. Para DeepSeek, selecione DeepSeek em Provedor.';
      return;
    }
    void update(async () => {
      const record = await sealCredential(value);
      await access('readwrite', (records, id) => records.put(record, id));
      saved = true;
      if (input.value.trim() === value) input.value = '';
    }, 'Chave salva nesta instalação.', 'Não foi possível salvar a chave. Você pode usá-la sem salvar.');
  };

  forget.onclick = () => void update(async () => {
    await access('readwrite', (records, id) => records.delete(id));
    saved = false;
    if (mode.value === 'key') input.value = '';
  }, 'Chave apagada deste navegador. Encerre qualquer conversa que ainda esteja usando a chave.', 'Não foi possível apagar a chave.');

  render();
  if (available) {
    void update(async () => { saved = Boolean(await readRecord()); }, '', 'Armazenamento local indisponível.');
  } else {
    status.textContent = 'Este navegador não oferece armazenamento local protegido para a chave.';
  }

  return {
    get hasSavedKey() { return saved; },
    async loadKey() {
      if (!available) return '';
      try {
        return await unsealCredential(await readRecord());
      } catch {
        status.textContent = 'Não foi possível recuperar a chave salva. Digite a chave novamente.';
        return '';
      }
    }
  };
}
