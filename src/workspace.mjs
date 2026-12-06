export function revealWindow(id, { scroll = false } = {}) {
  const panel = document.getElementById(id);
  const content = panel?.querySelector('.panel-content');
  if (content?.hidden) panel.querySelector('[data-collapse]')?.click();
  if (scroll) panel?.scrollIntoView({ block: 'start' });
}

export function initWorkspace() {
  const workspace = document.getElementById('workspace');
  const panels = [...workspace.querySelectorAll('[data-window]')];
  let expanded;

  function expand(panel) {
    const previous = expanded;
    if (previous) {
      previous.classList.remove('is-expanded');
      previous.querySelector('[data-expand]').setAttribute('aria-pressed', 'false');
    }
    expanded = previous === panel ? undefined : panel;
    workspace.classList.toggle('has-expanded', Boolean(expanded));
    if (expanded) {
      expanded.classList.add('is-expanded');
      expanded.querySelector('[data-expand]').setAttribute('aria-pressed', 'true');
      revealWindow(expanded.id, { scroll: true });
    }
  }

  function control(panel, attribute, symbol, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'window-control';
    button.setAttribute(attribute, '');
    button.textContent = symbol;
    button.setAttribute('aria-label', label);
    button.title = label;
    return button;
  }

  for (const panel of panels) {
    const header = panel.querySelector('.panel-header');
    const content = panel.querySelector('.panel-content');
    const title = header.querySelector('h2').textContent.trim();
    const collapse = control(panel, 'data-collapse', '−', 'Minimizar ' + title);
    const focus = control(panel, 'data-expand', '↗', 'Alternar ampliação de ' + title);
    const controls = document.createElement('div');
    controls.className = 'window-controls';
    collapse.setAttribute('aria-expanded', 'true');
    collapse.setAttribute('aria-controls', content.id);
    focus.setAttribute('aria-pressed', 'false');
    controls.append(collapse, focus);
    header.append(controls);
    collapse.onclick = () => {
      const hidden = !content.hidden;
      if (hidden && panel.id === 'camera-window' && !document.getElementById('camera-panel').hidden) {
        document.getElementById('camera-close').click();
        collapse.focus();
      }
      if (hidden && panel === expanded) expand(panel);
      content.hidden = hidden;
      collapse.textContent = hidden ? '+' : '−';
      collapse.setAttribute('aria-expanded', String(!hidden));
      collapse.setAttribute('aria-label', (hidden ? 'Restaurar ' : 'Minimizar ') + title);
      collapse.title = collapse.getAttribute('aria-label');
    };
    focus.onclick = () => expand(panel);
  }

  document.querySelectorAll('.workspace-header a[href^="#"]').forEach(link => {
    link.addEventListener('click', () => revealWindow(link.hash.slice(1)));
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && expanded && !event.defaultPrevented) expand(expanded);
  });
}
