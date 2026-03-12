function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderLayout({ title, description, body, keywords = '', themeName = 'amber', siteUrl = '', ogImage = '' }) {
  const feedUrl = siteUrl ? `${siteUrl.replace(/\/$/, '')}/rss.xml` : '/rss.xml';

  return `<!doctype html>
<html lang="zh-CN" data-theme="${escapeHtml(themeName)}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}">
    ${keywords ? `<meta name="keywords" content="${escapeHtml(keywords)}">` : ''}
    <meta property="og:title" content="${escapeHtml(title)}">
    <meta property="og:description" content="${escapeHtml(description)}">
    ${siteUrl ? `<meta property="og:url" content="${escapeHtml(siteUrl)}">` : ''}
    ${ogImage ? `<meta property="og:image" content="${escapeHtml(ogImage)}">` : ''}
    <link rel="alternate" type="application/rss+xml" title="RSS" href="${escapeHtml(feedUrl)}">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&family=Noto+Serif+SC:wght@400;600;700&display=swap" rel="stylesheet">
    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
    <link rel="stylesheet" href="/public/css/site.css">
  </head>
  <body>
    <div class="page-shell">
      <header class="site-header">
        <a class="brand-mark" href="/">Canvas Log</a>
        <nav class="site-nav">
          <a href="/">首页</a>
          <a href="/archive">归档</a>
          <a href="/search">搜索</a>
          <a href="/rss.xml">RSS</a>
          <a href="/admin/login">后台</a>
        </nav>
      </header>
      <main>${body}</main>
      <footer class="site-footer">
        <p>Native Node.js · File Based CMS · Bootstrap UI</p>
      </footer>
    </div>
  </body>
</html>`;
}
