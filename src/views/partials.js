function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderHighlightedText(value) {
  return escapeHtml(value).replaceAll('&lt;mark&gt;', '<mark>').replaceAll('&lt;/mark&gt;', '</mark>');
}

function formatDate(value) {
  return new Date(value).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

export function renderHero(site) {
  return `
    <section class="hero-panel">
      <div class="hero-copy">
        <p class="eyebrow">File-based publishing system</p>
        <h1>${escapeHtml(site.title)}</h1>
        <p class="hero-text">${escapeHtml(site.description)}</p>
        <form class="search-strip" action="/search" method="get">
          <input name="q" type="search" placeholder="搜索文章、标签、主题">
          <button type="submit">搜索</button>
        </form>
      </div>
      <div class="hero-card">
        <span>Volume 01</span>
        <strong>技术、设计、构建过程</strong>
        <p>以 Markdown 为内容源，保留轻量结构和明确的信息层级。</p>
      </div>
    </section>
  `;
}

export function renderPostCards(posts) {
  return `
    <div class="post-list">
      ${posts
        .map(
          (post) => `
            <article class="post-card">
              <div class="meta-line">
                <span>${formatDate(post.date)}</span>
                <span>${post.views || 0} 次阅读</span>
              </div>
              <h3><a href="/post/${encodeURIComponent(post.id)}">${escapeHtml(post.title)}</a></h3>
              <p>${post.matchedSnippet ? renderHighlightedText(post.matchedSnippet) : escapeHtml(post.excerpt || '')}</p>
              <div class="tag-row">
                ${(post.tags || []).map((tag) => `<a href="/tag/${encodeURIComponent(tag)}">#${escapeHtml(tag)}</a>`).join('')}
              </div>
            </article>
          `
        )
        .join('')}
    </div>
  `;
}

export function renderSidebar(overview) {
  return `
    <aside class="sidebar-panel">
      <section class="sidebar-card">
        <p class="eyebrow">Popular notes</p>
        ${overview.hotPosts
          .map(
            (post) => `
              <a class="sidebar-link" href="/post/${post.id}">
                <strong>${escapeHtml(post.title)}</strong>
                <span>${formatDate(post.date)}</span>
              </a>
            `
          )
          .join('')}
      </section>
      <section class="sidebar-card">
        <p class="eyebrow">Tags</p>
        <div class="tag-cloud">
          ${Object.entries(overview.tags)
            .map(([tag, count]) => `<a href="/tag/${encodeURIComponent(tag)}">${escapeHtml(tag)} <span>${count}</span></a>`)
            .join('')}
        </div>
      </section>
    </aside>
  `;
}

export function renderPostDetail(post) {
  return `
    <header class="post-header">
      <p class="eyebrow">Article</p>
      <h1>${escapeHtml(post.title)}</h1>
      <div class="meta-line">
        <span>${formatDate(post.date)}</span>
        <span>${escapeHtml(post.author || 'admin')}</span>
      </div>
      <div class="tag-row">
        ${(post.tags || []).map((tag) => `<a href="/tag/${encodeURIComponent(tag)}">#${escapeHtml(tag)}</a>`).join('')}
      </div>
    </header>
    <div class="markdown-body">${post.html}</div>
    ${
      post.navigation?.previous || post.navigation?.next
        ? `
          <nav class="post-pagination" aria-label="文章导航">
            ${
              post.navigation.previous
                ? `<a class="post-pagination-link" href="/post/${encodeURIComponent(post.navigation.previous.id)}"><span>上一篇</span><strong>${escapeHtml(post.navigation.previous.title)}</strong></a>`
                : '<div class="post-pagination-link is-empty"><span>上一篇</span><strong>已经是最早一篇</strong></div>'
            }
            ${
              post.navigation.next
                ? `<a class="post-pagination-link" href="/post/${encodeURIComponent(post.navigation.next.id)}"><span>下一篇</span><strong>${escapeHtml(post.navigation.next.title)}</strong></a>`
                : '<div class="post-pagination-link is-empty"><span>下一篇</span><strong>已经是最新一篇</strong></div>'
            }
          </nav>
        `
        : ''
    }
  `;
}

export function renderEmptyState(message) {
  return `
    <div class="empty-state">
      <p>${escapeHtml(message)}</p>
    </div>
  `;
}

export function renderSearchHeader(query, total) {
  return `
    <div class="section-heading">
      <p class="eyebrow">Search</p>
      <h2>${query ? `“${escapeHtml(query)}”` : '搜索文章'}</h2>
      <p>${query ? `找到 ${total} 篇相关文章` : '支持按标题、正文、摘要和标签检索。'}</p>
      <form class="search-strip inline" action="/search" method="get">
        <input name="q" type="search" value="${escapeHtml(query)}" placeholder="输入关键词">
        <button type="submit">搜索</button>
      </form>
    </div>
  `;
}

export function renderArchiveSection(archive) {
  return `
    <section class="archive-section">
      <div class="section-heading">
        <p class="eyebrow">Archive</p>
        <h2>文章归档</h2>
        <p>共 ${archive.totalPosts} 篇文章，按月份整理为 ${archive.totalMonths} 个归档分组。</p>
      </div>
      <div class="archive-list">
        ${archive.groups
          .map(
            (group) => `
              <article class="archive-card">
                <div class="archive-card-head">
                  <h3>${escapeHtml(group.label)}</h3>
                  <span>${group.count} 篇</span>
                </div>
                <div class="archive-posts">
                  ${group.posts
                    .map(
                      (post) => `
                        <a class="archive-link" href="/post/${encodeURIComponent(post.id)}">
                          <strong>${escapeHtml(post.title)}</strong>
                          <span>${formatDate(post.date)}</span>
                        </a>
                      `
                    )
                    .join('')}
                </div>
              </article>
            `
          )
          .join('')}
      </div>
    </section>
  `;
}

export function renderPagination({ page, total, limit, basePath = '/', query = {} }) {
  const totalPages = Math.max(1, Math.ceil(total / limit));

  if (totalPages <= 1) {
    return '';
  }

  const createHref = (targetPage) => {
    const params = new URLSearchParams(
      Object.entries({
        ...query,
        page: targetPage > 1 ? String(targetPage) : ''
      }).filter(([, value]) => value)
    );
    return params.toString() ? `${basePath}?${params.toString()}` : basePath;
  };

  return `
    <nav class="post-pagination list-pagination" aria-label="列表分页">
      ${
        page > 1
          ? `<a class="post-pagination-link" href="${createHref(page - 1)}"><span>上一页</span><strong>第 ${page - 1} 页</strong></a>`
          : '<div class="post-pagination-link is-empty"><span>上一页</span><strong>已经是第一页</strong></div>'
      }
      ${
        page < totalPages
          ? `<a class="post-pagination-link" href="${createHref(page + 1)}"><span>下一页</span><strong>第 ${page + 1} 页</strong></a>`
          : '<div class="post-pagination-link is-empty"><span>下一页</span><strong>已经是最后一页</strong></div>'
      }
    </nav>
  `;
}
