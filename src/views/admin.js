function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDate(value) {
  return new Date(value).toLocaleString('zh-CN');
}

function renderCsrfInput(csrfToken) {
  return csrfToken ? `<input type="hidden" name="_csrf" value="${escapeHtml(csrfToken)}">` : '';
}

function renderTrendChart(trend = []) {
  if (!trend.length) {
    return '<div class="empty-inline">还没有趋势数据。</div>';
  }

  const width = 640;
  const height = 220;
  const padding = 24;
  const maxViews = Math.max(...trend.map((item) => item.views), 1);
  const stepX = trend.length > 1 ? (width - padding * 2) / (trend.length - 1) : 0;
  const points = trend
    .map((item, index) => {
      const x = padding + index * stepX;
      const y = height - padding - (item.views / maxViews) * (height - padding * 2);
      return `${x},${y}`;
    })
    .join(' ');
  const areaPoints = `${padding},${height - padding} ${points} ${width - padding},${height - padding}`;

  return `
    <div class="chart-card">
      <div class="chart-meta">
        <strong>近 14 天访问趋势</strong>
        <span>峰值 ${maxViews}</span>
      </div>
      <svg class="trend-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="近 14 天访问趋势">
        <polygon class="trend-area" points="${areaPoints}"></polygon>
        <polyline class="trend-line" points="${points}"></polyline>
        ${trend
          .map((item, index) => {
            const x = padding + index * stepX;
            const y = height - padding - (item.views / maxViews) * (height - padding * 2);
            return `<circle cx="${x}" cy="${y}" r="4"></circle>`;
          })
          .join('')}
      </svg>
      <div class="chart-axis">
        ${trend
          .map((item) => `<span>${escapeHtml(item.date.slice(5))}</span>`)
          .join('')}
      </div>
    </div>
  `;
}

function renderStatusChart(statusCodes = []) {
  if (!statusCodes.length) {
    return '<div class="empty-inline">还没有状态码分布。</div>';
  }

  const maxCount = Math.max(...statusCodes.map((item) => item.count), 1);

  return `
    <div class="chart-card">
      <div class="chart-meta">
        <strong>状态码分布</strong>
        <span>${statusCodes.length} 类响应</span>
      </div>
      <div class="status-bars">
        ${statusCodes
          .map(
            (item) => `
              <div class="status-row">
                <span class="status-label">${item.statusCode}</span>
                <div class="status-bar-track">
                  <div class="status-bar-fill" style="width:${(item.count / maxCount) * 100}%"></div>
                </div>
                <strong>${item.count}</strong>
              </div>
            `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderAdminLayout({ title, user, body, csrfToken = '' }) {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)} | Canvas Log Admin</title>
    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
    <link rel="stylesheet" href="/public/css/site.css">
  </head>
  <body>
    <div class="page-shell admin-shell">
      <header class="site-header admin-header">
        <div>
          <a class="brand-mark" href="/admin/posts">Canvas Log Admin</a>
          <p class="admin-subtitle">内容后台与文件系统管理</p>
        </div>
        <nav class="site-nav admin-nav">
          <a href="/admin/posts">文章</a>
          <a href="/admin/post/new">新建</a>
          <a href="/admin/analytics">统计</a>
          <a href="/admin/logs">日志</a>
          <a href="/admin/users">账户</a>
          <a href="/admin/settings">设置</a>
          <a href="/admin/backup">备份</a>
          <a href="/">前台</a>
          ${
            user
              ? `<form action="/admin/logout" method="post">${renderCsrfInput(csrfToken)}<button class="ghost-button" type="submit">退出 ${escapeHtml(user.username)}</button></form>`
              : ''
          }
        </nav>
      </header>
      <main>${body}</main>
    </div>
  </body>
</html>`;
}

export function renderLoginPage(errorMessage = '', values = {}, csrfToken = '') {
  return `
    <section class="content-shell narrow">
      <div class="admin-panel">
        <p class="eyebrow">Admin access</p>
        <h1>登录后台</h1>
        ${errorMessage ? `<p class="form-error">${escapeHtml(errorMessage)}</p>` : ''}
        <form class="admin-form" action="/admin/login" method="post">
          ${renderCsrfInput(csrfToken)}
          <label>
            <span>用户名</span>
            <input name="username" type="text" value="${escapeHtml(values.username || '')}" required>
          </label>
          <label>
            <span>密码</span>
            <input name="password" type="password" required>
          </label>
          <button class="btn-primary" type="submit">登录</button>
        </form>
      </div>
    </section>
  `;
}

export function renderPostsAdminPage(posts, filters = {}, csrfToken = '') {
  return `
    <section class="content-shell">
      <div class="section-heading admin-heading">
        <div>
          <p class="eyebrow">Content</p>
          <h2>文章管理</h2>
        </div>
        <a class="btn-primary" href="/admin/post/new">写新文章</a>
      </div>
      <form class="admin-filter-bar" action="/admin/posts" method="get">
        <input name="q" type="search" value="${escapeHtml(filters.query || '')}" placeholder="搜索标题、标签、摘要">
        <select name="status">
          <option value="all" ${filters.status === 'all' || !filters.status ? 'selected' : ''}>全部状态</option>
          <option value="published" ${filters.status === 'published' ? 'selected' : ''}>published</option>
          <option value="draft" ${filters.status === 'draft' ? 'selected' : ''}>draft</option>
        </select>
        <button class="btn-primary" type="submit">筛选</button>
      </form>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>标题</th>
              <th>状态</th>
              <th>标签</th>
              <th>日期</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${
              posts.length
                ? posts
                    .map(
                      (post) => `
                        <tr>
                          <td>${escapeHtml(post.title)}</td>
                          <td><span class="status-pill">${escapeHtml(post.status)}</span></td>
                          <td>${(post.tags || []).map((tag) => `#${escapeHtml(tag)}`).join(' ')}</td>
                          <td>${formatDate(post.date)}</td>
                          <td>
                            <div class="table-actions">
                              <a href="/admin/post/edit/${encodeURIComponent(post.id)}">编辑</a>
                              ${post.status === 'published' ? `<a href="/post/${encodeURIComponent(post.id)}">查看</a>` : '<span class="muted-text">草稿未公开</span>'}
                              <form action="/admin/post/${encodeURIComponent(post.id)}/delete" method="post">
                                ${renderCsrfInput(csrfToken)}
                                <button class="danger-button" type="submit">删除</button>
                              </form>
                            </div>
                          </td>
                        </tr>
                      `
                    )
                    .join('')
                : '<tr><td colspan="5"><div class="empty-inline">没有匹配的文章。</div></td></tr>'
            }
          </tbody>
        </table>
      </div>
    </section>
  `;
}

export function renderPostEditorPage({ mode = 'create', errorMessage = '', values = {}, csrfToken = '' } = {}) {
  const isEdit = mode === 'edit';
  const action = isEdit ? `/admin/post/${encodeURIComponent(values.id || '')}` : '/admin/post';

  return `
    <section class="content-shell narrow">
      <div class="admin-panel">
        <p class="eyebrow">${isEdit ? 'Edit article' : 'New article'}</p>
        <h1>${isEdit ? '编辑文章' : '创建文章'}</h1>
        ${errorMessage ? `<p class="form-error">${escapeHtml(errorMessage)}</p>` : ''}
        <form class="admin-form" action="${action}" method="post">
          ${renderCsrfInput(csrfToken)}
          <label>
            <span>标题</span>
            <input name="title" type="text" value="${escapeHtml(values.title || '')}" required>
          </label>
          <label>
            <span>标签</span>
            <input name="tags" type="text" value="${escapeHtml(values.tags || '')}" placeholder="Node.js, 架构设计">
          </label>
          <label>
            <span>状态</span>
            <select name="status">
              <option value="published" ${values.status === 'draft' ? '' : 'selected'}>published</option>
              <option value="draft" ${values.status === 'draft' ? 'selected' : ''}>draft</option>
            </select>
          </label>
          <label>
            <span>Markdown 内容</span>
            <textarea name="content" rows="18" required>${escapeHtml(values.content || '')}</textarea>
          </label>
          <div class="editor-actions">
            <button class="btn-primary" type="submit">${isEdit ? '保存更新' : '发布文章'}</button>
            ${isEdit ? `<a class="text-link" href="/admin/posts">返回列表</a>` : ''}
          </div>
        </form>
        <div class="admin-panel inline-panel upload-panel">
          <p class="eyebrow">Image upload</p>
          <h3>上传文章配图</h3>
          <form class="admin-form upload-form" data-upload-form>
            ${renderCsrfInput(csrfToken)}
            <label>
              <span>选择图片</span>
              <input name="image" type="file" accept="image/jpeg,image/png,image/gif,image/webp" required>
            </label>
            <button class="btn-primary" type="submit">上传图片</button>
            <p class="muted-text" data-upload-status>支持 JPEG / PNG / GIF / WebP，上传后可一键插入 Markdown。</p>
          </form>
          <div class="upload-result" data-upload-result hidden>
            <input type="text" readonly data-upload-url>
            <button class="ghost-button" type="button" data-insert-markdown>插入 Markdown</button>
          </div>
        </div>
      </div>
    </section>
    <script>
      (() => {
        const form = document.querySelector('[data-upload-form]');
        const status = document.querySelector('[data-upload-status]');
        const result = document.querySelector('[data-upload-result]');
        const urlInput = document.querySelector('[data-upload-url]');
        const insertButton = document.querySelector('[data-insert-markdown]');
        const editor = document.querySelector('textarea[name="content"]');
        if (!form || !status || !result || !urlInput || !insertButton || !editor) return;

        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          const formData = new FormData(form);
          status.textContent = '上传中...';
          result.hidden = true;

          try {
            const response = await fetch('/api/upload', {
              method: 'POST',
              body: formData,
              credentials: 'same-origin'
            });
            const payload = await response.json();
            if (!response.ok) {
              throw new Error(payload.message || '上传失败');
            }

            urlInput.value = payload.url;
            status.textContent = '上传成功，可复制链接或插入 Markdown。';
            result.hidden = false;
          } catch (error) {
            status.textContent = error.message;
          }
        });

        insertButton.addEventListener('click', () => {
          const alt = 'image';
          const markdown = '\\n![' + alt + '](' + urlInput.value + ')\\n';
          editor.setRangeText(markdown, editor.selectionStart, editor.selectionEnd, 'end');
          editor.focus();
        });
      })();
    </script>
  `;
}

export function renderLogsPage(logs, filters = {}) {
  const exportParams = new URLSearchParams();

  if (filters.date) {
    exportParams.set('date', filters.date);
  }

  if (filters.type) {
    exportParams.set('type', filters.type);
  }

  return `
    <section class="content-shell">
      <div class="section-heading">
        <div class="admin-title-row">
          <div>
            <p class="eyebrow">Audit trail</p>
            <h2>系统日志</h2>
          </div>
          <a class="btn-primary" href="/api/admin/logs/export${exportParams.toString() ? `?${exportParams.toString()}` : ''}">导出 CSV</a>
        </div>
      </div>
      <form class="admin-filter-bar" action="/admin/logs" method="get">
        <input name="date" type="date" value="${escapeHtml(filters.date || '')}">
        <input name="type" type="text" value="${escapeHtml(filters.type || '')}" placeholder="article_create">
        <button class="btn-primary" type="submit">筛选</button>
      </form>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>时间</th>
              <th>类型</th>
              <th>用户</th>
              <th>IP</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            ${
              logs.length
                ? logs
                    .map(
                      (log) => `
                        <tr>
                          <td>${formatDate(log.timestamp)}</td>
                          <td>${escapeHtml(log.type)}</td>
                          <td>${escapeHtml(log.user)}</td>
                          <td>${escapeHtml(log.ip)}</td>
                          <td>${escapeHtml(log.message)}</td>
                        </tr>
                      `
                    )
                    .join('')
                : '<tr><td colspan="5"><div class="empty-inline">当前筛选条件下没有日志记录。</div></td></tr>'
            }
          </tbody>
        </table>
      </div>
    </section>
  `;
}

export function renderAnalyticsPage(analytics) {
  return `
    <section class="content-shell">
      <div class="section-heading">
        <p class="eyebrow">Traffic</p>
        <h2>访问统计</h2>
      </div>
      <div class="stats-grid">
        <article class="stat-card">
          <span>今日访问</span>
          <strong>${analytics.todayViews}</strong>
        </article>
        <article class="stat-card">
          <span>近 7 天</span>
          <strong>${analytics.weekViews}</strong>
        </article>
        <article class="stat-card">
          <span>近 30 天</span>
          <strong>${analytics.monthViews}</strong>
        </article>
        <article class="stat-card">
          <span>独立访客</span>
          <strong>${analytics.uniqueVisitors}</strong>
        </article>
      </div>
      <div class="analytics-visual-grid">
        ${renderTrendChart(analytics.trend)}
        ${renderStatusChart(analytics.statusCodes)}
      </div>
      <div class="content-grid admin-dashboard-grid">
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>热门路径</th>
                <th>访问量</th>
              </tr>
            </thead>
            <tbody>
              ${
                analytics.topPosts.length
                  ? analytics.topPosts
                      .map(
                        (item) => `
                          <tr>
                            <td>${escapeHtml(item.title || item.path)}<div class="muted-text">${escapeHtml(item.path)}</div></td>
                            <td>${item.views}</td>
                          </tr>
                        `
                      )
                      .join('')
                  : '<tr><td colspan="2"><div class="empty-inline">还没有可展示的访问数据。</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>最近访问</th>
                <th>访客</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              ${
                analytics.recentVisitors.length
                  ? analytics.recentVisitors
                      .map(
                        (item) => `
                          <tr>
                            <td>${escapeHtml(item.path)}<div class="muted-text">${formatDate(item.timestamp)}</div></td>
                            <td>${escapeHtml(item.ip)}</td>
                            <td>${item.statusCode}</td>
                          </tr>
                        `
                      )
                      .join('')
                  : '<tr><td colspan="3"><div class="empty-inline">还没有访问日志。</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>来源类型</th>
                <th>次数</th>
              </tr>
            </thead>
            <tbody>
              ${
                analytics.referrerTypes?.length
                  ? analytics.referrerTypes
                      .map(
                        (item) => `
                          <tr>
                            <td>${escapeHtml(item.type)}</td>
                            <td>${item.count}</td>
                          </tr>
                        `
                      )
                      .join('')
                  : '<tr><td colspan="2"><div class="empty-inline">还没有来源数据。</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>具体来源</th>
                <th>访问量</th>
              </tr>
            </thead>
            <tbody>
              ${
                analytics.referrers?.length
                  ? analytics.referrers
                      .map(
                        (item) => `
                          <tr>
                            <td>${escapeHtml(item.source)}</td>
                            <td>${item.count}</td>
                          </tr>
                        `
                      )
                      .join('')
                  : '<tr><td colspan="2"><div class="empty-inline">还没有来源明细。</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>状态码</th>
                <th>次数</th>
              </tr>
            </thead>
            <tbody>
              ${
                analytics.statusCodes?.length
                  ? analytics.statusCodes
                      .map(
                        (item) => `
                          <tr>
                            <td>${item.statusCode}</td>
                            <td>${item.count}</td>
                          </tr>
                        `
                      )
                      .join('')
                  : '<tr><td colspan="2"><div class="empty-inline">还没有状态码数据。</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}

export function renderUsersPage(users, state = {}, csrfToken = '') {
  return `
    <section class="content-shell">
      <div class="section-heading">
        <p class="eyebrow">Accounts</p>
        <h2>账户管理</h2>
      </div>
      ${state.userError ? `<div class="admin-panel inline-panel"><p class="form-error">${escapeHtml(state.userError)}</p></div>` : ''}
      <div class="content-grid admin-users-grid">
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>用户名</th>
                <th>邮箱</th>
                <th>角色</th>
                <th>创建时间</th>
                <th>最近登录</th>
              </tr>
            </thead>
            <tbody>
              ${
                users.length
                  ? users
                      .map(
                        (user) => `
                          <tr>
                            <td>${escapeHtml(user.username)}${state.currentUserId === user.id ? ' <span class="status-pill">当前用户</span>' : ''}</td>
                            <td>${escapeHtml(user.email || '-')}</td>
                            <td>${escapeHtml(user.role || 'admin')}</td>
                            <td>${formatDate(user.createdAt)}</td>
                            <td>
                              ${user.lastLogin ? formatDate(user.lastLogin) : '<span class="muted-text">从未登录</span>'}
                              ${
                                state.currentUserId !== user.id
                                  ? `<form action="/admin/user/${encodeURIComponent(user.id)}/delete" method="post">${renderCsrfInput(csrfToken)}<button class="danger-button" type="submit">删除</button></form>`
                                  : ''
                              }
                            </td>
                          </tr>
                        `
                      )
                      .join('')
                  : '<tr><td colspan="5"><div class="empty-inline">还没有管理员账户。</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
        <div class="admin-stack">
          <div class="admin-panel">
            <p class="eyebrow">Create admin</p>
            <h3>新增管理员</h3>
            ${state.createError ? `<p class="form-error">${escapeHtml(state.createError)}</p>` : ''}
            <form class="admin-form" action="/admin/user" method="post">
              ${renderCsrfInput(csrfToken)}
              <label>
                <span>用户名</span>
                <input name="username" type="text" value="${escapeHtml(state.createValues?.username || '')}" required>
              </label>
              <label>
                <span>邮箱</span>
                <input name="email" type="email" value="${escapeHtml(state.createValues?.email || '')}">
              </label>
              <label>
                <span>初始密码</span>
                <input name="password" type="password" required>
              </label>
              <button class="btn-primary" type="submit">创建管理员</button>
            </form>
          </div>
          <div class="admin-panel">
            <p class="eyebrow">Security</p>
            <h3>修改当前密码</h3>
            ${state.passwordError ? `<p class="form-error">${escapeHtml(state.passwordError)}</p>` : ''}
            <form class="admin-form" action="/admin/user/password" method="post">
              ${renderCsrfInput(csrfToken)}
              <label>
                <span>当前密码</span>
                <input name="currentPassword" type="password" required>
              </label>
              <label>
                <span>新密码</span>
                <input name="nextPassword" type="password" required>
              </label>
              <button class="btn-primary" type="submit">更新密码</button>
            </form>
          </div>
        </div>
      </div>
    </section>
  `;
}

export function renderSettingsPage(config, state = {}, csrfToken = '') {
  const values = {
    title: state.values?.title ?? config.site?.title ?? '',
    description: state.values?.description ?? config.site?.description ?? '',
    author: state.values?.author ?? config.site?.author ?? '',
    url: state.values?.url ?? config.site?.url ?? '',
    postsPerPage: state.values?.postsPerPage ?? config.site?.postsPerPage ?? 10,
    keywords: state.values?.keywords ?? config.seo?.keywords ?? '',
    ogImage: state.values?.ogImage ?? config.seo?.ogImage ?? '',
    themeName: state.values?.themeName ?? config.theme?.name ?? 'amber',
    sessionTimeout: state.values?.sessionTimeout ?? config.security?.sessionTimeout ?? 43200,
    maxLoginAttempts: state.values?.maxLoginAttempts ?? config.security?.maxLoginAttempts ?? 5,
    maxFileSizeMb: state.values?.maxFileSizeMb ?? ((config.upload?.maxFileSize || 5242880) / (1024 * 1024)).toFixed(1),
    allowedTypes:
      state.values?.allowedTypes ??
      (Array.isArray(config.upload?.allowedTypes) ? config.upload.allowedTypes.join(', ') : 'image/jpeg, image/png, image/gif, image/webp')
  };

  return `
    <section class="content-shell narrow">
      <div class="admin-panel">
        <p class="eyebrow">Site settings</p>
        <h1>站点配置</h1>
        ${state.successMessage ? `<p class="status-pill">${escapeHtml(state.successMessage)}</p>` : ''}
        ${state.errorMessage ? `<p class="form-error">${escapeHtml(state.errorMessage)}</p>` : ''}
        <form class="admin-form" action="/admin/settings" method="post">
          ${renderCsrfInput(csrfToken)}
          <label>
            <span>站点标题</span>
            <input name="title" type="text" value="${escapeHtml(values.title)}" required>
          </label>
          <label>
            <span>站点描述</span>
            <textarea name="description" rows="4" required>${escapeHtml(values.description)}</textarea>
          </label>
          <label>
            <span>作者</span>
            <input name="author" type="text" value="${escapeHtml(values.author)}" required>
          </label>
          <label>
            <span>站点 URL</span>
            <input name="url" type="url" value="${escapeHtml(values.url)}" required>
          </label>
          <label>
            <span>首页每页文章数</span>
            <input name="postsPerPage" type="number" min="1" max="50" value="${escapeHtml(values.postsPerPage)}" required>
          </label>
          <label>
            <span>SEO 关键词</span>
            <input name="keywords" type="text" value="${escapeHtml(values.keywords)}" placeholder="Node.js, 博客, Markdown">
          </label>
          <label>
            <span>OG 图片</span>
            <input name="ogImage" type="text" value="${escapeHtml(values.ogImage)}" placeholder="https://example.com/cover.jpg 或 /uploads/images/...">
          </label>
          <label>
            <span>主题</span>
            <select name="themeName">
              <option value="amber" ${values.themeName === 'amber' ? 'selected' : ''}>Amber</option>
              <option value="graphite" ${values.themeName === 'graphite' ? 'selected' : ''}>Graphite</option>
            </select>
          </label>
          <label>
            <span>会话时长（秒）</span>
            <input name="sessionTimeout" type="number" min="300" max="604800" value="${escapeHtml(values.sessionTimeout)}" required>
          </label>
          <label>
            <span>最大登录失败次数</span>
            <input name="maxLoginAttempts" type="number" min="1" max="20" value="${escapeHtml(values.maxLoginAttempts)}" required>
          </label>
          <label>
            <span>上传大小限制（MB）</span>
            <input name="maxFileSizeMb" type="number" min="1" max="20" step="0.5" value="${escapeHtml(values.maxFileSizeMb)}" required>
          </label>
          <label>
            <span>允许上传类型</span>
            <input name="allowedTypes" type="text" value="${escapeHtml(values.allowedTypes)}" placeholder="image/jpeg, image/png, image/gif, image/webp" required>
          </label>
          <div class="editor-actions">
            <button class="btn-primary" type="submit">保存配置</button>
          </div>
        </form>
      </div>
    </section>
  `;
}

export function renderBackupPage(backups, state = {}, csrfToken = '') {
  return `
    <section class="content-shell">
      <div class="section-heading admin-heading">
        <div>
          <p class="eyebrow">Backup center</p>
          <h2>数据备份</h2>
        </div>
        <div class="table-actions">
          <form action="/admin/backup/create" method="post">
            ${renderCsrfInput(csrfToken)}
            <button class="btn-primary" type="submit">创建备份</button>
          </form>
          <a class="ghost-button" href="/api/admin/backup/export">导出最新备份</a>
        </div>
      </div>
      ${state.successMessage ? `<div class="admin-panel inline-panel"><p class="status-pill">${escapeHtml(state.successMessage)}</p></div>` : ''}
      ${state.errorMessage ? `<div class="admin-panel inline-panel"><p class="form-error">${escapeHtml(state.errorMessage)}</p></div>` : ''}
      <div class="admin-panel inline-panel">
        <p class="muted-text">系统会保留最近 7 份备份，并在服务运行期间按天自动补一份计划备份。恢复前会先生成一份保护性快照。</p>
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>备份时间</th>
              <th>类型</th>
              <th>文件数</th>
              <th>大小</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${
              backups.length
                ? backups
                    .map(
                      (backup) => `
                        <tr>
                          <td>${formatDate(backup.createdAt)}</td>
                          <td><span class="status-pill">${escapeHtml(backup.reason)}</span></td>
                          <td>${backup.fileCount}</td>
                          <td>${formatBackupSize(backup.size)}</td>
                          <td>
                            <div class="table-actions">
                              <a href="/api/admin/backup/export?id=${encodeURIComponent(backup.id)}">下载</a>
                              <form action="/admin/backup/${encodeURIComponent(backup.id)}/restore" method="post" onsubmit="return confirm('恢复会覆盖当前文章、配置、用户、上传文件和日志，确认继续？');">
                                ${renderCsrfInput(csrfToken)}
                                <button class="danger-button" type="submit">恢复</button>
                              </form>
                            </div>
                          </td>
                        </tr>
                      `
                    )
                    .join('')
                : '<tr><td colspan="5"><div class="empty-inline">还没有可用备份。</div></td></tr>'
            }
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function formatBackupSize(size) {
  const value = Number(size || 0);

  if (value < 1024) {
    return `${value} B`;
  }

  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }

  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}
