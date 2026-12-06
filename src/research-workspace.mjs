import { renderGrounding } from './grounding.mjs';

export function showResearch({ answer = '', source, grounding, status }) {
  const workspace = document.getElementById('research-workspace');
  const sources = document.getElementById('research-sources');
  const content = document.getElementById('research-answer');
  const state = document.getElementById('research-state');
  workspace.hidden = false;
  document.getElementById('research-reopen').hidden = false;
  workspace.dataset.status = status;
  state.textContent = {
    confirming: 'Aguardando confirmação',
    reading: 'Consultando a página',
    searching: 'Aguardando resultado do Gemini',
    complete: 'Consulta concluída',
    unverified: 'Resposta sem fontes retornadas',
    failed: 'Consulta sem resultado'
  }[status];
  content.textContent = answer || (['complete', 'unverified'].includes(status)
    ? 'A consulta não retornou uma resposta de texto.'
    : 'O resultado aparecerá aqui.');
  sources.replaceChildren();
  const grounded = renderGrounding(grounding);
  if (grounded) {
    sources.append(grounded);
  } else if (source) {
    const link = document.createElement('a');
    link.href = source;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = new URL(source).hostname;
    const detail = document.createElement('p');
    detail.textContent = 'Endereço recuperado pelo Gemini';
    sources.append(link, detail);
  } else {
    sources.textContent = 'Nenhuma fonte retornada.';
  }
}

export function initResearchWorkspace() {
  document.getElementById('research-reopen').onclick = () => {
    document.getElementById('research-workspace').hidden = false;
  };
  document.getElementById('research-close').onclick = () => {
    document.getElementById('research-workspace').hidden = true;
  };
}
