export const controllerId = 'jarvis_controller';
export const controllerName = 'JARVIS Controller';
export const controllerKey = 'jarvis-ios-controller';
export const receiptKey = 'jarvis-ios-battery-pending';
export const receiptLifetime = 5 * 60 * 1000;

export const commands = Object.freeze(Object.fromEntries([
  ['whatsapp', '◉', 'WhatsApp', 'Abra o WhatsApp. Para mensagens, use o comando específico do app Mensagens.', 'Abra App → WhatsApp.'],
  ['spotify', '♫', 'Spotify', 'Abra o Spotify.', 'Abra App → Spotify.'],
  ['apple_music', '♪', 'Apple Music', 'Abra o app Música.', 'Abra App → Música.'],
  ['apple_maps', '⌖', 'Apple Maps', 'Mostre um destino no Mapas. valor = destino.', 'Use Mostrar Itinerários, com valor em Destino.', 'destination', true],
  ['google_maps', '⌖', 'Google Maps', 'Mostre um destino no Google Maps. valor = destino.', 'Codifique valor para URL e abra https://www.google.com/maps/dir/?api=1&destination=[valor codificado].', 'destination', true],
  ['calendar', '▦', 'Calendário', 'Abra o Calendário.', 'Abra App → Calendário.'],
  ['reminders', '☑', 'Lembretes', 'Abra o app Lembretes.', 'Abra App → Lembretes.'],
  ['flashlight', '✦', 'Lanterna', 'Altere a lanterna. valor = on ou off.', 'Configure a lanterna com ações fixas Ligar e Desligar.', 'switch', true],
  ['battery', '▰', 'Bateria', 'Consulte a bateria do iPhone.', 'Obtenha o nível da bateria, arredonde para inteiro e devolva apenas o número de 0 a 100.'],
  ['wifi', '≋', 'Wi-Fi', 'Altere o Wi-Fi. valor = on ou off.', 'Configure o Wi-Fi com ações fixas Ligar e Desligar.', 'switch', true],
  ['bluetooth', 'ᛒ', 'Bluetooth', 'Altere o Bluetooth. valor = on ou off.', 'Configure o Bluetooth com ações fixas Ligar e Desligar.', 'switch', true],
  ['volume', '◖', 'Volume', 'Ajuste o volume de mídia. valor = 0 a 100 (inteiro em texto).', 'Converta valor em número e use Definir Volume de mídia com a escala indicada pelo Atalhos.', 'percent', true],
  ['brightness', '☀', 'Brilho', 'Ajuste o brilho. valor = 0 a 100 (inteiro em texto).', 'Converta valor em número e use Definir Brilho com a escala indicada pelo Atalhos.', 'percent', true],
  ['focus', '☾', 'Modo Foco', 'Altere o Foco escolhido pelo usuário no Atalho. valor = on ou off.', 'Use Definir Foco com um modo fixo escolhido no Atalhos.', 'switch', true],
  ['health_steps', '♡', 'Saúde · passos', 'Consulte os passos de hoje. Resultado local no iPhone.', 'Busque amostras de passos de hoje de uma fonte autorizada e fale o resultado localmente.', undefined, true],
  ['health_heart', '♡', 'Saúde · frequência cardíaca', 'Consulte o registro mais recente. Resultado local no iPhone.', 'Busque a amostra mais recente de frequência cardíaca e fale valor e data localmente.', undefined, true],
  ['call', '☎', 'Ligação', 'Prepare uma chamada. valor = número internacional com + e DDI.', 'Use Ligar com o número validado, após confirmação.', 'phone', true],
  ['message', '✉', 'Enviar mensagem', 'Prepare SMS/iMessage. valor = número internacional e texto = mensagem.', 'Use Enviar Mensagem e mantenha a interface de composição visível.', 'message', true],
  ['camera', '◎', 'Câmera', 'Abra a câmera do iPhone.', 'Abra App → Câmera.'],
  ['notes', '▤', 'Notas', 'Crie uma nota. texto = conteúdo.', 'Use Criar Nota com o conteúdo validado, após confirmação.', 'text', true]
].map(([id, icon, label, description, instructions, input, sensitive = false]) =>
  [id, Object.freeze({ id, icon, label, description, instructions, input, sensitive })]
)));

export function commandTool(config) {
  return {
    name: controllerId,
    description: 'Prepara um comando para o Atalho JARVIS Controller. Use somente estes comandos habilitados: ' +
      config.commands.map(id => id + ' — ' + commands[id].description).join(' '),
    parameters: {
      type: 'OBJECT',
      required: ['comando'],
      properties: {
        comando: { type: 'STRING', enum: config.commands },
        valor: { type: 'STRING', description: 'Valor específico do comando. Omita quando dispensável.' },
        texto: { type: 'STRING', description: 'Conteúdo de uma mensagem ou nota. Omita nos demais comandos.' }
      }
    }
  };
}

export function controllerArgs(config, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args) || !Object.hasOwn(args, 'comando') ||
      !config.commands.includes(args.comando) || Object.keys(args).some(key => !['comando', 'valor', 'texto'].includes(key))) return null;
  const command = commands[args.comando];
  if (!command) return null;
  const value = args.valor;
  const text = args.texto;
  const validText = typeof text === 'string' && text.trim().length > 0 && text.length <= 400;
  const cleanValue = typeof value === 'string' && value === value.trim();
  const phone = cleanValue && /^\+[1-9]\d{7,14}$/.test(value);
  const acceptsValue = ['destination', 'switch', 'percent', 'phone', 'message'].includes(command.input);
  const acceptsText = ['message', 'text'].includes(command.input);
  if ((acceptsValue ? !cleanValue : Object.hasOwn(args, 'valor')) ||
      (acceptsText ? !validText : Object.hasOwn(args, 'texto'))) return null;
  if (command.input === 'destination' && (!value || value.length > 160 || /[\u0000-\u001f\u007f]/.test(value))) return null;
  if (command.input === 'switch' && !['on', 'off'].includes(value)) return null;
  if (command.input === 'percent' && !/^(100|[1-9]?[0-9])$/.test(value)) return null;
  if (['phone', 'message'].includes(command.input) && !phone) return null;
  return { comando: command.id, ...(acceptsValue ? { valor: value } : {}), ...(acceptsText ? { texto: text } : {}) };
}

export function controllerURL(input, receipt, pageURL) {
  const query = new URLSearchParams({
    name: controllerName, input: 'text', text: JSON.stringify({ versao: 1, ...input })
  });
  if (!receipt) return 'shortcuts://run-shortcut?' + query;
  const callback = new URL('./index.html', pageURL);
  callback.searchParams.set('jarvis_receipt', receipt);
  for (const [key, outcome] of [['x-success', 'success'], ['x-cancel', 'cancel'], ['x-error', 'error']]) {
    callback.searchParams.set('outcome', outcome);
    query.set(key, callback.href);
  }
  return 'shortcuts://x-callback-url/run-shortcut?' + query;
}

export function batteryReceipt(search, pending, now = Date.now()) {
  const query = new URLSearchParams(search);
  if (!pending || !/^[a-f0-9-]{36}$/.test(pending.id) || pending.id !== query.get('jarvis_receipt') ||
      !Number.isFinite(pending.expires) || pending.expires <= now) return null;
  const outcome = query.get('outcome');
  if (outcome === 'success') {
    const result = query.get('result')?.trim();
    if (!/^(100|[1-9]?[0-9])$/.test(result ?? '')) return { status: 'invalid_result' };
    return { status: 'success', battery: Number(result) };
  }
  return ['cancel', 'error'].includes(outcome) ? { status: outcome } : null;
}
