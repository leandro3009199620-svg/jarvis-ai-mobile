const ENDPOINT = 'https://api.deepseek.com/chat/completions';
export const MODELS = ['deepseek-v4-flash', 'deepseek-v4-pro'];
const SYSTEM = 'Você é JARVIS. Responda em português brasileiro com clareza, tom profissional e natural. Seja objetivo e trate o usuário como senhor quando apropriado. Nesta sessão você conversa por texto. Você não tem ferramentas, acesso à web ou acesso ao aparelho. Nunca afirme ter pesquisado, aberto aplicativos ou executado ações.';

const errors = {
  400: 'Solicitação inválida para o modelo selecionado.',
  401: 'Chave DeepSeek inválida ou não autorizada.',
  402: 'Saldo insuficiente na conta DeepSeek.',
  403: 'Acesso ao DeepSeek recusado.',
  429: 'Limite de requisições do DeepSeek atingido. Aguarde e tente novamente.',
  500: 'Erro interno do DeepSeek.',
  503: 'DeepSeek temporariamente indisponível.'
};

export function createDeepSeekChat(key, model, fetchRequest = fetch) {
  if (!key) throw new Error('Informe sua chave API DeepSeek.');
  if (!MODELS.includes(model)) throw new Error('Selecione um modelo DeepSeek válido.');
  let history = [];

  async function complete(messages, maxTokens, signal) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal.aborted) cancel();
    signal.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(cancel, 45000);
    try {
      const response = await fetchRequest(ENDPOINT, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
        body: JSON.stringify({ model, messages, max_tokens: maxTokens, thinking: { type: 'disabled' } }),
        signal: controller.signal
      });
      if (!response.ok) throw new Error('HTTP ' + response.status + ' · ' + (errors[response.status] || 'O DeepSeek recusou a solicitação.'));
      const data = await response.json();
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) throw new Error('O DeepSeek retornou uma resposta sem texto.');
      return text.trim().slice(0, 16000).split(key).join('[oculto]');
    } catch (error) {
      if (signal.aborted) throw error;
      if (controller.signal.aborted) throw new Error('O DeepSeek demorou demais para responder.');
      if (error instanceof TypeError) throw new Error('Falha de rede ou CORS ao acessar o DeepSeek.');
      if (error instanceof SyntaxError) throw new Error('O DeepSeek retornou um formato inesperado.');
      throw error;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
    }
  }

  return {
    async test(signal) {
      await complete([{ role: 'user', content: 'Responda apenas OK.' }], 16, signal);
    },
    async reply(text, signal) {
      if (text.length > 8000) throw new Error('A mensagem deve ter até 8.000 caracteres.');
      if (text.includes(key)) throw new Error('Remova a chave DeepSeek da mensagem.');
      const user = { role: 'user', content: text };
      const answer = await complete([{ role: 'system', content: SYSTEM }, ...history, user], 2048, signal);
      if (!signal.aborted) history = [...history, user, { role: 'assistant', content: answer }].slice(-12);
      return answer;
    }
  };
}
