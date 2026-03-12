function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttribute(value) {
  return escapeHtml(value).replaceAll('`', '&#96;');
}

function highlightCode(code, language) {
  const escaped = escapeHtml(code);
  const normalized = String(language || '').toLowerCase();

  if (['js', 'javascript', 'ts', 'typescript', 'json'].includes(normalized)) {
    return escaped
      .replace(/(&quot;.*?&quot;)/g, '<span class="token-string">$1</span>')
      .replace(/\b(const|let|var|function|return|async|await|import|from|export|if|else|new|throw|try|catch|for|while|switch|case|break|continue|true|false|null)\b/g, '<span class="token-keyword">$1</span>')
      .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="token-number">$1</span>');
  }

  if (['bash', 'sh', 'shell'].includes(normalized)) {
    return escaped
      .replace(/(^|\s)(npm|node|git|cd|ls|cp|mv|rm|echo)(?=\s|$)/gm, '$1<span class="token-keyword">$2</span>')
      .replace(/(&quot;.*?&quot;)/g, '<span class="token-string">$1</span>');
  }

  if (['html', 'xml'].includes(normalized)) {
    return escaped
      .replace(/(&lt;\/?)([a-zA-Z0-9-]+)/g, '$1<span class="token-keyword">$2</span>')
      .replace(/([a-zA-Z-:]+)=(&quot;.*?&quot;)/g, '<span class="token-number">$1</span>=$2')
      .replace(/(&quot;.*?&quot;)/g, '<span class="token-string">$1</span>');
  }

  if (normalized === 'css') {
    return escaped
      .replace(/([.#]?[a-zA-Z][\w-]*)(\s*\{)/g, '<span class="token-keyword">$1</span>$2')
      .replace(/([a-z-]+)(:\s*)([^;]+)(;?)/g, '<span class="token-number">$1</span>$2<span class="token-string">$3</span>$4');
  }

  return escaped;
}

function sanitizeUrl(rawUrl) {
  const value = String(rawUrl || '').trim();

  if (!value) {
    return '';
  }

  if (value.startsWith('/')) {
    return value;
  }

  if (/^https?:\/\//i.test(value) || /^mailto:/i.test(value)) {
    return value;
  }

  return '';
}

function renderInline(text) {
  const escaped = escapeHtml(text);

  return escaped
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_match, alt, src) => {
      const safeSrc = sanitizeUrl(src);

      if (!safeSrc) {
        return escapeHtml(_match);
      }

      return `<img src="${escapeAttribute(safeSrc)}" alt="${escapeAttribute(alt)}">`;
    })
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label, href) => {
      const safeHref = sanitizeUrl(href);

      if (!safeHref) {
        return escapeHtml(_match);
      }

      const extra = safeHref.startsWith('http') ? ' target="_blank" rel="noreferrer noopener"' : '';
      return `<a href="${escapeAttribute(safeHref)}"${extra}>${label}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>')
    .replace(/(?<!_)_([^_]+)_(?!_)/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function createListState(type, indent) {
  return { type, indent, items: [] };
}

function flushParagraph(buffer, html) {
  if (!buffer.length) {
    return;
  }

  html.push(`<p>${renderInline(buffer.join(' '))}</p>`);
  buffer.length = 0;
}

function flushBlockquote(buffer, html) {
  if (!buffer.length) {
    return;
  }

  html.push(`<blockquote>${buffer.map((line) => `<p>${renderInline(line)}</p>`).join('')}</blockquote>`);
  buffer.length = 0;
}

function flushLists(stack, html) {
  while (stack.length) {
    const list = stack.pop();
    const rendered = `<${list.type}>${list.items.join('')}</${list.type}>`;
    const target = stack[stack.length - 1];

    if (target) {
      appendNestedList(target, rendered);
    } else {
      html.push(rendered);
    }
  }
}

function pushListItem(stack, listType, indent, content) {
  while (stack.length && indent < stack[stack.length - 1].indent) {
    const closed = stack.pop();
    const target = stack[stack.length - 1];

    if (target) {
      appendNestedList(target, `<${closed.type}>${closed.items.join('')}</${closed.type}>`);
    }
  }

  if (!stack.length || indent > stack[stack.length - 1].indent || stack[stack.length - 1].type !== listType) {
    stack.push(createListState(listType, indent));
  }

  const current = stack[stack.length - 1];
  current.items.push(`<li>${renderInline(content)}</li>`);
}

function appendNestedList(target, rendered) {
  const lastIndex = target.items.length - 1;
  target.items[lastIndex] = target.items[lastIndex].replace(/<\/li>$/, `${rendered}</li>`);
}

export function parseSimpleMarkdown(markdown) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const html = [];
  const paragraphBuffer = [];
  const blockquoteBuffer = [];
  const listStack = [];
  let inCode = false;
  let codeBuffer = [];
  let codeLanguage = '';

  const flushTextBlocks = () => {
    flushParagraph(paragraphBuffer, html);
    flushBlockquote(blockquoteBuffer, html);
    flushLists(listStack, html);
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      flushParagraph(paragraphBuffer, html);
      flushBlockquote(blockquoteBuffer, html);
      flushLists(listStack, html);

      if (!inCode) {
        inCode = true;
        codeBuffer = [];
        codeLanguage = trimmed.slice(3).trim().replace(/[^\w-]/g, '');
      } else {
        const className = codeLanguage ? ` class="language-${escapeAttribute(codeLanguage)}"` : '';
        html.push(`<pre><code${className}>${highlightCode(codeBuffer.join('\n'), codeLanguage)}</code></pre>`);
        inCode = false;
        codeBuffer = [];
        codeLanguage = '';
      }
      continue;
    }

    if (inCode) {
      codeBuffer.push(line);
      continue;
    }

    if (!trimmed) {
      flushTextBlocks();
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);

    if (headingMatch) {
      flushTextBlocks();
      const level = headingMatch[1].length;
      html.push(`<h${level}>${renderInline(headingMatch[2].trim())}</h${level}>`);
      continue;
    }

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      flushTextBlocks();
      html.push('<hr>');
      continue;
    }

    const blockquoteMatch = line.match(/^>\s?(.*)$/);

    if (blockquoteMatch) {
      flushParagraph(paragraphBuffer, html);
      flushLists(listStack, html);
      blockquoteBuffer.push(blockquoteMatch[1]);
      continue;
    }

    const unorderedMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);

    if (unorderedMatch) {
      flushParagraph(paragraphBuffer, html);
      flushBlockquote(blockquoteBuffer, html);
      pushListItem(listStack, 'ul', unorderedMatch[1].length, unorderedMatch[2]);
      continue;
    }

    const orderedMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);

    if (orderedMatch) {
      flushParagraph(paragraphBuffer, html);
      flushBlockquote(blockquoteBuffer, html);
      pushListItem(listStack, 'ol', orderedMatch[1].length, orderedMatch[2]);
      continue;
    }

    if (listStack.length) {
      const current = listStack[listStack.length - 1];
      current.items[current.items.length - 1] = current.items[current.items.length - 1].replace(/<\/li>$/, ` ${renderInline(trimmed)}</li>`);
      continue;
    }

    if (blockquoteBuffer.length) {
      blockquoteBuffer[blockquoteBuffer.length - 1] += ` ${trimmed}`;
      continue;
    }

    paragraphBuffer.push(trimmed);
  }

  flushTextBlocks();

  if (inCode) {
    const className = codeLanguage ? ` class="language-${escapeAttribute(codeLanguage)}"` : '';
    html.push(`<pre><code${className}>${highlightCode(codeBuffer.join('\n'), codeLanguage)}</code></pre>`);
  }

  return html.join('\n');
}
