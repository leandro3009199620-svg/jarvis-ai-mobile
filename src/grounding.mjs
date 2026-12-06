function httpsLink(value) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function collectGrounding(turn, metadata) {
  if (!metadata || typeof metadata !== 'object') return;
  if (Array.isArray(metadata.groundingChunks)) {
    for (const chunk of metadata.groundingChunks.slice(0, 20)) {
      if (turn.sources.size >= 12) break;
      const href = httpsLink(chunk?.web?.uri);
      const title = chunk?.web?.title;
      if (href) turn.sources.set(href, (typeof title === 'string' && title.trim().slice(0, 200)) || new URL(href).hostname);
    }
  }
  const html = metadata.searchEntryPoint?.renderedContent;
  if (typeof html === 'string' && html.length <= 24000 && html.trim()) turn.suggestions = html;
  if (turn.sources.size || turn.suggestions || metadata.webSearchQueries?.length) turn.searched = true;
}

function newLink(href) {
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  return anchor;
}

function renderSuggestions(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const container = document.createElement('div');
  container.className = 'grounding-suggestions';
  const host = document.createElement('div');
  container.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const allowed = new Set(['div', 'span', 'a', 'p', 'ul', 'li', 'strong', 'b', 'small', 'svg', 'path', 'g']);
  const svgAttrs = ['viewBox', 'width', 'height', 'd', 'fill', 'fill-rule', 'clip-rule', 'stroke', 'transform'];
  let suggestionCount = 0;

  function copy(node, depth) {
    if (depth > 12) return null;
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent);
    if (!allowed.has(node.localName)) return null;
    let element;
    if (node.localName === 'a') {
      const url = httpsLink(node.getAttribute('href'));
      if (!url || suggestionCount >= 5) return null;
      suggestionCount++;
      element = newLink(url);
    } else if (node.namespaceURI === 'http://www.w3.org/2000/svg') {
      if (!['svg', 'path', 'g'].includes(node.localName)) return null;
      element = document.createElementNS(node.namespaceURI, node.localName);
      for (const attribute of svgAttrs) {
        const value = node.getAttribute(attribute);
        if (value && !/url\s*\(/i.test(value)) element.setAttribute(attribute, value);
      }
    } else {
      element = document.createElement(node.localName);
    }
    if (node.hasAttribute('class')) element.setAttribute('class', node.getAttribute('class'));
    if (node.hasAttribute('aria-label')) element.setAttribute('aria-label', node.getAttribute('aria-label'));
    for (const child of node.childNodes) {
      const clean = copy(child, depth + 1);
      if (clean) element.append(clean);
    }
    return element;
  }

  for (const child of template.content.childNodes) {
    const clean = copy(child, 0);
    if (clean) shadow.append(clean);
  }
  if (!suggestionCount) return null;
  // Keep provider styles within the widget. Constructed stylesheets ignore @import.
  const css = [...template.content.querySelectorAll('style')].map(style => style.textContent).join('\n');
  if (css && typeof CSSStyleSheet.prototype.replaceSync === 'function') {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    shadow.adoptedStyleSheets = [sheet];
  }
  return container;
}

export function renderGrounding(turn) {
  if (!turn?.searched) return null;
  const panel = document.createElement('div');
  panel.className = 'grounding';
  if (turn.sources.size) {
    const list = document.createElement('ul');
    list.setAttribute('aria-label', 'Fontes da resposta');
    for (const [href, title] of turn.sources) {
      const item = document.createElement('li');
      const anchor = newLink(href);
      anchor.textContent = title;
      item.append(anchor);
      list.append(item);
    }
    panel.append(list);
  }
  if (turn.suggestions) {
    const suggestions = renderSuggestions(turn.suggestions);
    if (suggestions) panel.append(suggestions);
  }
  return panel.childNodes.length ? panel : null;
}
