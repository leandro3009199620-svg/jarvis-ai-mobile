export function brokerSettings(address, code) {
  if (!/^[a-zA-Z0-9_-]{32,128}$/.test(code)) return null;
  try {
    const url = new URL(address);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search || url.pathname !== '/live-token') {
      return null;
    }
    return { address: url.href, code };
  } catch {
    return null;
  }
}

const errors = {
  invalid_access_code: 'O código de acesso ao servidor está incorreto.',
  origin_forbidden: 'O servidor não autoriza a origem desta instalação.',
  server_not_configured: 'O servidor ainda não tem os segredos ou o limite configurados.',
  server_rate_limit: 'O servidor atingiu o limite de emissão de tokens. Aguarde um minuto.',
  google_rate_limit: 'O Google limitou a emissão de tokens temporários (HTTP 429).',
  google_rejected_configuration: 'O Google recusou a configuração do servidor. Confira a chave Gemini no servidor.',
  google_invalid_response: 'O Google retornou um token temporário em formato inesperado.',
  google_unavailable: 'O servidor não conseguiu emitir o token no Google.'
};

export async function brokerToken({ address, code }, signal, request = fetch) {
  let response;
  try {
    response = await request(address, {
      method: 'POST', headers: { Authorization: 'Bearer ' + code }, mode: 'cors',
      credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)])
    });
  } catch {
    throw new Error('Não consegui acessar o servidor de tokens. Confira o endereço, a rede e a origem autorizada.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errors[data?.error] ?? 'O servidor recusou o pedido (HTTP ' + response.status + ').');
  if (typeof data?.token !== 'string' || !/^auth_tokens\/[A-Za-z0-9_.+=/-]{8,4096}$/.test(data.token)) {
    throw new Error('O servidor retornou um token temporário em formato inesperado.');
  }
  return data.token;
}
