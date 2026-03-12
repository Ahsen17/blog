import { getArchiveOverview, getPostById, getPostsOverview, listAllPosts, listPosts, listPostsByTag, searchPosts } from '../services/postService.js';
import { getSiteConfig } from '../services/siteConfigService.js';
import { renderLayout } from '../views/layout.js';
import {
  renderArchiveSection,
  renderHero,
  renderPagination,
  renderPostCards,
  renderSidebar,
  renderPostDetail,
  renderEmptyState,
  renderSearchHeader
} from '../views/partials.js';
import { sendHtml, sendJson, sendXml } from '../utils/http.js';

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildLayoutMeta(siteConfig, overrides = {}) {
  return {
    keywords: siteConfig.seo?.keywords || '',
    themeName: siteConfig.theme?.name || 'amber',
    siteUrl: siteConfig.site?.url || '',
    ogImage: siteConfig.seo?.ogImage || '',
    ...overrides
  };
}

export async function renderHomePage(_req, res, context) {
  const overview = await getPostsOverview();
  const page = Math.max(1, Number.parseInt(context.url.searchParams.get('page') || '1', 10) || 1);
  const paged = await listPosts({ page, limit: overview.site.postsPerPage });
  const body = `
    ${renderHero(overview.site)}
    <section class="content-shell">
      <div class="content-grid">
        <div>
          <div class="section-heading">
            <p class="eyebrow">Latest writing</p>
            <h2>最近发布</h2>
          </div>
          ${renderPostCards(paged.posts)}
          ${renderPagination({ page: paged.page, total: paged.total, limit: paged.limit, basePath: '/' })}
        </div>
        ${renderSidebar(overview)}
      </div>
    </section>
  `;

  sendHtml(res, 200, renderLayout({ title: overview.site.title, description: overview.site.description, body, ...buildLayoutMeta(overview) }));
}

export async function renderPostPage(_req, res, context) {
  const post = await getPostById(context.params.id);

  if (!post) {
    sendHtml(res, 404, await renderNotFoundPage());
    return;
  }

  const overview = await getPostsOverview();
  const body = `
    <section class="content-shell post-shell">
      <div class="content-grid">
        <article class="post-article">
          ${renderPostDetail(post)}
        </article>
        ${renderSidebar(overview)}
      </div>
    </section>
  `;

  sendHtml(
    res,
    200,
    renderLayout({
      title: `${post.title} | ${overview.site.title}`,
      description: post.excerpt,
      body,
      ...buildLayoutMeta(overview)
    })
  );
}

export async function renderTagPage(_req, res, context) {
  const overview = await getPostsOverview();
  const posts = await listPostsByTag(context.params.tagName);
  const body = `
    <section class="content-shell">
      <div class="section-heading">
        <p class="eyebrow">Tag archive</p>
        <h2>#${escapeHtml(context.params.tagName)}</h2>
      </div>
      ${posts.posts.length ? renderPostCards(posts.posts) : renderEmptyState('这个标签下还没有文章。')}
    </section>
  `;

  sendHtml(
    res,
    200,
    renderLayout({
      title: `#${context.params.tagName} | ${overview.site.title}`,
      description: `标签 ${context.params.tagName} 下的文章列表`,
      body,
      ...buildLayoutMeta(overview)
    })
  );
}

export async function renderSearchPage(_req, res, context) {
  const overview = await getPostsOverview();
  const q = context.url.searchParams.get('q') || '';
  const results = await searchPosts(q);
  const body = `
    <section class="content-shell">
      ${renderSearchHeader(q, results.posts.length)}
      ${q ? (results.posts.length ? renderPostCards(results.posts) : renderEmptyState('没有找到匹配的文章。')) : renderEmptyState('输入关键词后开始搜索。')}
    </section>
  `;

  sendHtml(
    res,
    200,
    renderLayout({
      title: `${q ? `搜索: ${q}` : '搜索'} | ${overview.site.title}`,
      description: '搜索博客文章',
      body,
      ...buildLayoutMeta(overview)
    })
  );
}

export async function renderArchivePage(_req, res) {
  const archive = await getArchiveOverview();
  const overview = await getPostsOverview();
  const body = `
    <section class="content-shell">
      <div class="content-grid">
        <div>${archive.groups.length ? renderArchiveSection(archive) : renderEmptyState('还没有已发布文章可归档。')}</div>
        ${renderSidebar(overview)}
      </div>
    </section>
  `;

  sendHtml(
    res,
    200,
    renderLayout({
      title: `归档 | ${archive.site.title}`,
      description: `${archive.site.title} 的文章归档`,
      body,
      ...buildLayoutMeta(archive)
    })
  );
}

export async function handleArchiveApi(_req, res) {
  const archive = await getArchiveOverview();
  sendJson(res, 200, archive);
}

export async function handleRssFeed(_req, res) {
  const [config, postsResult] = await Promise.all([getSiteConfig(), listAllPosts()]);
  const siteUrl = normalizeSiteUrl(config.site?.url || 'http://localhost:3000');
  const posts = postsResult.posts.filter((item) => item.status === 'published').slice(0, 20);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(config.site.title)}</title>
    <link>${escapeXml(siteUrl)}</link>
    <description>${escapeXml(config.site.description)}</description>
    <language>zh-CN</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    ${posts
      .map(
        (post) => `
    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${escapeXml(`${siteUrl}/post/${encodeURIComponent(post.id)}`)}</link>
      <guid>${escapeXml(`${siteUrl}/post/${encodeURIComponent(post.id)}`)}</guid>
      <pubDate>${new Date(post.date).toUTCString()}</pubDate>
      <description>${escapeXml(post.excerpt || '')}</description>
    </item>`
      )
      .join('')}
  </channel>
</rss>`;

  sendXml(res, 200, xml);
}

export async function handleSitemapXml(_req, res) {
  const [config, postsResult] = await Promise.all([getSiteConfig(), listAllPosts()]);
  const siteUrl = normalizeSiteUrl(config.site?.url || 'http://localhost:3000');
  const posts = postsResult.posts.filter((item) => item.status === 'published');
  const tags = [...new Set(posts.flatMap((item) => item.tags || []))];
  const urls = [
    { loc: `${siteUrl}/`, lastmod: new Date().toISOString() },
    { loc: `${siteUrl}/archive`, lastmod: new Date().toISOString() },
    { loc: `${siteUrl}/search`, lastmod: new Date().toISOString() },
    { loc: `${siteUrl}/rss.xml`, lastmod: new Date().toISOString() },
    ...posts.map((post) => ({
      loc: `${siteUrl}/post/${encodeURIComponent(post.id)}`,
      lastmod: new Date(post.date).toISOString()
    })),
    ...tags.map((tag) => ({
      loc: `${siteUrl}/tag/${encodeURIComponent(tag)}`,
      lastmod: new Date().toISOString()
    }))
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${urls
    .map(
      (item) => `<url><loc>${escapeXml(item.loc)}</loc><lastmod>${escapeXml(item.lastmod)}</lastmod></url>`
    )
    .join('')}
</urlset>`;

  sendXml(res, 200, xml);
}

export async function renderNotFoundPage() {
  return renderLayout({
    title: '页面不存在',
    description: '未找到请求的页面',
    body: `
      <section class="content-shell narrow">
        <div class="empty-state">
          <p class="eyebrow">404</p>
          <h2>页面不存在</h2>
          <p>你访问的内容不存在，或者已经被移动。</p>
          <a class="btn-primary" href="/">返回首页</a>
        </div>
      </section>
    `
  });
}

export async function renderErrorPage() {
  return renderLayout({
    title: '服务器错误',
    description: '服务器暂时无法处理请求',
    body: `
      <section class="content-shell narrow">
        <div class="empty-state">
          <p class="eyebrow">500</p>
          <h2>服务器暂时不可用</h2>
          <p>请稍后重试。</p>
          <a class="btn-primary" href="/">返回首页</a>
        </div>
      </section>
    `
  });
}

function escapeXml(value) {
  return escapeHtml(value == null ? '' : String(value));
}

function normalizeSiteUrl(value) {
  return String(value || 'http://localhost:3000').replace(/\/$/, '');
}
