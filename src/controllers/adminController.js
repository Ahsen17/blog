import {
  authenticateUser,
  clearLoginFailures,
  createSession,
  createUser,
  deleteUser,
  destroySession,
  ensureLoginAllowed,
  getSessionUser,
  listUsers,
  recordLoginFailure,
  updateUser,
  updateUserPassword
} from '../services/authService.js';
import { exportSystemLogs, getAnalyticsSummary, listAccessVisitors, listSystemLogs, logSystemEvent } from '../services/logService.js';
import { createPost, deletePost, getAdminPostById, listAdminPosts, updatePost } from '../services/postService.js';
import { createBackupSnapshot, exportBackupSnapshot, listBackups, restoreBackupSnapshot } from '../services/backupService.js';
import { getSiteConfig, updateSiteConfig } from '../services/siteConfigService.js';
import { saveUploadedImage } from '../services/uploadService.js';
import { parseCookies, serializeCookie } from '../utils/cookies.js';
import { readFormBody, readJsonBody, readMultipartForm, redirect, sendHtml, sendJson } from '../utils/http.js';
import { createCsrfToken } from '../utils/security.js';
import {
  renderAdminLayout,
  renderAnalyticsPage,
  renderBackupPage,
  renderLoginPage,
  renderLogsPage,
  renderPostEditorPage,
  renderPostsAdminPage,
  renderSettingsPage,
  renderUsersPage
} from '../views/admin.js';

export async function renderAdminLoginPage(_req, res) {
  const csrf = getCsrfContext(_req);
  sendHtml(
    res,
    200,
    renderAdminLayout({
      title: '管理员登录',
      body: renderLoginPage('', {}, csrf.token)
    }),
    csrf.headers
  );
}

export async function handleAdminLogin(req, res) {
  if (!(await validateCsrf(req, res, { login: true }))) {
    return;
  }

  const form = req.formBody || (await readFormBody(req));
  const ip = getRequestIp(req);
  const username = form.username || '';
  const csrf = getCsrfContext(req);

  try {
    await ensureLoginAllowed({ username, ipAddress: ip });
  } catch (error) {
    sendHtml(
      res,
      429,
      renderAdminLayout({
        title: '管理员登录',
        body: renderLoginPage('登录失败次数过多，请稍后再试。', { username }, csrf.token)
      }),
      csrf.headers
    );
    return;
  }

  const user = await authenticateUser(username, form.password || '');

  if (!user) {
    const state = await recordLoginFailure({ username, ipAddress: ip });
    await logSystemEvent({
      type: 'login_failure',
      user: username || 'anonymous',
      ip,
      level: 'warn',
      message: `登录失败，剩余尝试次数: ${state.remainingAttempts}`
    });

    sendHtml(
      res,
      401,
      renderAdminLayout({
        title: '管理员登录',
        body: renderLoginPage(
          state.lockedUntil ? '登录失败次数过多，请 15 分钟后再试。' : '用户名或密码错误。默认账户：admin / admin123',
          { username },
          csrf.token
        )
      }),
      csrf.headers
    );
    return;
  }

  clearLoginFailures({ username, ipAddress: ip });
  const session = await createSession(user);
  await logSystemEvent({
    type: 'login',
    user: user.username,
    ip,
    message: '用户登录成功'
  });

  redirect(res, '/admin/posts', 302, {
    'Set-Cookie': [
      serializeCookie('blog_session', session.token, {
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
        maxAge: session.maxAge
      }),
      serializeCookie('blog_csrf', createCsrfToken(), {
        path: '/',
        sameSite: 'Lax',
        maxAge: session.maxAge
      })
    ]
  });
}

export async function handleAdminLogout(req, res) {
  if (!(await validateCsrf(req, res))) {
    return;
  }

  const cookies = parseCookies(req.headers.cookie || '');
  await destroySession(cookies.blog_session);
  redirect(res, '/admin/login', 302, {
    'Set-Cookie': [
      serializeCookie('blog_session', '', {
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
        maxAge: 0
      }),
      serializeCookie('blog_csrf', '', {
        path: '/',
        sameSite: 'Lax',
        maxAge: 0
      })
    ]
  });
}

export async function renderAdminPostsPage(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  const url = new URL(req.url || '/admin/posts', `http://${req.headers.host || 'localhost'}`);
  const query = url.searchParams.get('q') || '';
  const status = url.searchParams.get('status') || 'all';
  const posts = await listAdminPosts({ query, status });
  const csrf = getCsrfContext(req);
  sendHtml(
    res,
    200,
    renderAdminLayout({
      title: '文章管理',
      user,
      body: renderPostsAdminPage(posts.posts, { query, status }, csrf.token),
      csrfToken: csrf.token
    }),
    csrf.headers
  );
}

export async function renderAdminNewPostPage(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  const csrf = getCsrfContext(req);
  sendHtml(
    res,
    200,
    renderAdminLayout({
      title: '新建文章',
      user,
      body: renderPostEditorPage({ mode: 'create', csrfToken: csrf.token }),
      csrfToken: csrf.token
    }),
    csrf.headers
  );
}

export async function renderAdminEditPostPage(req, res, context) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  const post = await getAdminPostById(context.params.id);
  const csrf = getCsrfContext(req);

  if (!post) {
    sendHtml(
      res,
      404,
      renderAdminLayout({
        title: '文章不存在',
        user,
        body: '<section class="content-shell narrow"><div class="empty-state"><p>未找到要编辑的文章。</p></div></section>'
      })
    );
    return;
  }

  sendHtml(
    res,
    200,
    renderAdminLayout({
      title: `编辑: ${post.title}`,
      user,
      body: renderPostEditorPage({
        mode: 'edit',
        csrfToken: csrf.token,
        values: {
          id: post.id,
          title: post.title,
          tags: (post.tags || []).join(', '),
          status: post.status,
          content: post.content
        }
      }),
      csrfToken: csrf.token
    }),
    csrf.headers
  );
}

export async function handleAdminCreatePost(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  if (!(await validateCsrf(req, res, { user }))) {
    return;
  }

  const form = req.formBody || (await readFormBody(req));

  try {
    await createPost({
      title: form.title,
      tags: (form.tags || '').split(','),
      status: form.status || 'published',
      content: form.content,
      author: user.username
    });

    await logSystemEvent({
      type: 'article_create',
      user: user.username,
      ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown',
      message: `创建文章: ${form.title || 'untitled'}`
    });

    redirect(res, '/admin/posts');
  } catch (error) {
    const csrf = getCsrfContext(req);
    sendHtml(
      res,
      400,
      renderAdminLayout({
        title: '新建文章',
        user,
        body: renderPostEditorPage({
          mode: 'create',
          errorMessage: error.message,
          values: form,
          csrfToken: csrf.token
        }),
        csrfToken: csrf.token
      }),
      csrf.headers
    );
  }
}

export async function handleAdminUpdatePost(req, res, context) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  if (!(await validateCsrf(req, res, { user }))) {
    return;
  }

  const form = req.formBody || (await readFormBody(req));

  try {
    await updatePost(context.params.id, {
      title: form.title,
      tags: (form.tags || '').split(','),
      status: form.status || 'draft',
      content: form.content,
      author: user.username
    });

    await logSystemEvent({
      type: 'article_update',
      user: user.username,
      ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown',
      message: `更新文章: ${form.title || context.params.id}`
    });

    redirect(res, '/admin/posts');
  } catch (error) {
    const csrf = getCsrfContext(req);
    sendHtml(
      res,
      400,
      renderAdminLayout({
        title: '编辑文章',
        user,
        body: renderPostEditorPage({
          mode: 'edit',
          errorMessage: error.message,
          csrfToken: csrf.token,
          values: {
            id: context.params.id,
            ...form
          }
        }),
        csrfToken: csrf.token
      }),
      csrf.headers
    );
  }
}

export async function handleAdminDeletePost(req, res, context) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  if (!(await validateCsrf(req, res, { user }))) {
    return;
  }

  try {
    const post = await getAdminPostById(context.params.id);
    await deletePost(context.params.id);

    await logSystemEvent({
      type: 'article_delete',
      user: user.username,
      ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown',
      message: `删除文章: ${post?.title || context.params.id}`
    });

    redirect(res, '/admin/posts');
  } catch {
    sendHtml(
      res,
      404,
      renderAdminLayout({
        title: '删除失败',
        user,
        body: '<section class="content-shell narrow"><div class="empty-state"><p>文章不存在或已经被删除。</p></div></section>'
      })
    );
  }
}

export async function renderAdminLogsPage(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  const url = new URL(req.url || '/admin/logs', `http://${req.headers.host || 'localhost'}`);
  const date = url.searchParams.get('date') || '';
  const type = url.searchParams.get('type') || '';
  const logs = await listSystemLogs({ date, type });
  const csrf = getCsrfContext(req);

  sendHtml(
    res,
    200,
    renderAdminLayout({
      title: '系统日志',
      user,
      body: renderLogsPage(logs, { date, type }),
      csrfToken: csrf.token
    }),
    csrf.headers
  );
}

export async function renderAdminAnalyticsPage(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  const analytics = await getAnalyticsSummary();
  const csrf = getCsrfContext(req);

  sendHtml(
    res,
    200,
    renderAdminLayout({
      title: '访问统计',
      user,
      body: renderAnalyticsPage(analytics),
      csrfToken: csrf.token
    }),
    csrf.headers
  );
}

export async function renderAdminUsersPage(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  const users = await listUsers();
  const csrf = getCsrfContext(req);

  sendHtml(
    res,
    200,
    renderAdminLayout({
      title: '账户管理',
      user,
      body: renderUsersPage(users, { currentUserId: user.id }, csrf.token),
      csrfToken: csrf.token
    }),
    csrf.headers
  );
}

export async function renderAdminSettingsPage(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  const url = new URL(req.url || '/admin/settings', `http://${req.headers.host || 'localhost'}`);
  const csrf = getCsrfContext(req);
  const config = await getSiteConfig();
  const success = url.searchParams.get('success') === '1' ? '站点配置已更新。' : '';

  sendHtml(
    res,
    200,
    renderAdminLayout({
      title: '站点设置',
      user,
      body: renderSettingsPage(config, { successMessage: success }, csrf.token),
      csrfToken: csrf.token
    }),
    csrf.headers
  );
}

export async function renderAdminBackupPage(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  const url = new URL(req.url || '/admin/backup', `http://${req.headers.host || 'localhost'}`);
  const csrf = getCsrfContext(req);
  const backups = await listBackups();
  const success = url.searchParams.get('success');
  const state = {
    successMessage:
      success === 'create'
        ? '备份已创建。'
        : success === 'restore'
          ? '备份已恢复。'
          : '',
    errorMessage: url.searchParams.get('error') || ''
  };

  sendHtml(
    res,
    200,
    renderAdminLayout({
      title: '数据备份',
      user,
      body: renderBackupPage(backups, state, csrf.token),
      csrfToken: csrf.token
    }),
    csrf.headers
  );
}

export async function handleAdminCreateUser(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  if (!(await validateCsrf(req, res, { user }))) {
    return;
  }

  const form = req.formBody || (await readFormBody(req));

  try {
    await createUser({
      username: form.username,
      password: form.password,
      email: form.email,
      role: 'admin'
    });

    await logSystemEvent({
      type: 'user_create',
      user: user.username,
      ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown',
      message: `创建管理员: ${form.username || 'unknown'}`
    });

    redirect(res, '/admin/users');
  } catch (error) {
    const users = await listUsers();
    const csrf = getCsrfContext(req);
    sendHtml(
      res,
      400,
      renderAdminLayout({
        title: '账户管理',
        user,
        body: renderUsersPage(users, {
          currentUserId: user.id,
          createError: error.message,
          createValues: form
        }, csrf.token),
        csrfToken: csrf.token
      }),
      csrf.headers
    );
  }
}

export async function handleAdminChangePassword(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  if (!(await validateCsrf(req, res, { user }))) {
    return;
  }

  const form = req.formBody || (await readFormBody(req));

  try {
    await updateUserPassword(user.id, form.currentPassword, form.nextPassword);

    await logSystemEvent({
      type: 'password_change',
      user: user.username,
      ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown',
      message: '修改管理员密码'
    });

    redirect(res, '/admin/users');
  } catch (error) {
    const users = await listUsers();
    const csrf = getCsrfContext(req);
    sendHtml(
      res,
      400,
      renderAdminLayout({
        title: '账户管理',
        user,
        body: renderUsersPage(users, {
          currentUserId: user.id,
          passwordError: error.message
        }, csrf.token),
        csrfToken: csrf.token
      }),
      csrf.headers
    );
  }
}

export async function handleAdminUpdateSettings(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  if (!(await validateCsrf(req, res, { user }))) {
    return;
  }

  const form = req.formBody || (await readFormBody(req));

  try {
    await updateSiteConfig({
      title: form.title,
      description: form.description,
      author: form.author,
      url: form.url,
      postsPerPage: form.postsPerPage,
      themeName: form.themeName,
      seo: {
        keywords: form.keywords,
        ogImage: form.ogImage
      },
      security: {
        sessionTimeout: form.sessionTimeout,
        maxLoginAttempts: form.maxLoginAttempts
      },
      upload: {
        maxFileSizeMb: form.maxFileSizeMb,
        allowedTypes: form.allowedTypes
      }
    });

    await logSystemEvent({
      type: 'site_config_update',
      user: user.username,
      ip: getRequestIp(req),
      message: '更新站点配置'
    });

    redirect(res, '/admin/settings?success=1');
  } catch (error) {
    const csrf = getCsrfContext(req);
    const config = await getSiteConfig();
    sendHtml(
      res,
      400,
      renderAdminLayout({
        title: '站点设置',
        user,
        body: renderSettingsPage(config, { errorMessage: error.message, values: form }, csrf.token),
        csrfToken: csrf.token
      }),
      csrf.headers
    );
  }
}

export async function handleAdminCreateBackup(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  if (!(await validateCsrf(req, res, { user }))) {
    return;
  }

  try {
    const backup = await createBackupSnapshot({ reason: `manual:${user.username}` });

    await logSystemEvent({
      type: 'backup_create',
      user: user.username,
      ip: getRequestIp(req),
      message: `创建备份: ${backup.id}`
    });

    redirect(res, '/admin/backup?success=create');
  } catch (error) {
    redirect(res, `/admin/backup?error=${encodeURIComponent(error.message || '备份创建失败')}`);
  }
}

export async function handleAdminRestoreBackup(req, res, context) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  if (!(await validateCsrf(req, res, { user }))) {
    return;
  }

  try {
    const result = await restoreBackupSnapshot(context.params.id);

    await logSystemEvent({
      type: 'backup_restore',
      user: user.username,
      ip: getRequestIp(req),
      message: `恢复备份: ${result.id}`
    });

    redirect(res, '/admin/backup?success=restore');
  } catch (error) {
    redirect(res, `/admin/backup?error=${encodeURIComponent(error.message || '备份恢复失败')}`);
  }
}

export async function handleAdminDeleteUser(req, res, context) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  if (!(await validateCsrf(req, res, { user }))) {
    return;
  }

  try {
    await deleteUser(context.params.id, { actingUserId: user.id });

    await logSystemEvent({
      type: 'user_delete',
      user: user.username,
      ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown',
      message: `删除管理员: ${context.params.id}`
    });

    redirect(res, '/admin/users');
  } catch (error) {
    const users = await listUsers();
    const csrf = getCsrfContext(req);
    sendHtml(
      res,
      400,
      renderAdminLayout({
        title: '账户管理',
        user,
        body: renderUsersPage(users, {
          currentUserId: user.id,
          userError: error.message
        }, csrf.token),
        csrfToken: csrf.token
      }),
      csrf.headers
    );
  }
}

export async function handleImageUpload(req, res) {
  const user = await requireAdmin(req, res);

  if (!user) {
    return;
  }

  const cookies = parseCookies(req.headers.cookie || '');

  if (!cookies.blog_csrf) {
    sendJson(res, 403, { message: 'CSRF token is missing' });
    return;
  }

  try {
    const form = await readMultipartForm(req, { maxBytes: 6 * 1024 * 1024 });

    if (form.fields._csrf !== cookies.blog_csrf) {
      sendJson(res, 403, { message: 'CSRF token mismatch' });
      return;
    }

    const file = form.files.find((item) => item.fieldName === 'image');
    const upload = await saveUploadedImage(file);

    await logSystemEvent({
      type: 'upload',
      user: user.username,
      ip: getRequestIp(req),
      message: `上传图片: ${upload.filename}`
    });

    sendJson(res, 201, upload);
  } catch (error) {
    const statusCode = error.code === 'REQUEST_TOO_LARGE' ? 413 : error.statusCode || 400;
    sendJson(res, statusCode, { message: error.message || 'Upload failed' });
  }
}

export async function handleAdminAnalyticsSummaryApi(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const analytics = await getAnalyticsSummary();
  sendJson(res, 200, { analytics });
}

export async function handleAdminSettingsApi(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const config = await getSiteConfig();
  sendJson(res, 200, { config });
}

export async function handleAdminPostsApi(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const url = new URL(req.url || '/api/admin/posts', `http://${req.headers.host || 'localhost'}`);
  const query = url.searchParams.get('q') || '';
  const status = url.searchParams.get('status') || 'all';
  const posts = await listAdminPosts({ query, status });
  sendJson(res, 200, posts);
}

export async function handleAdminUsersApi(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const users = await listUsers();
  sendJson(res, 200, {
    users: users.map((item) => sanitizeUser(item)),
    currentUserId: user.id
  });
}

export async function handleAdminUserDetailApi(req, res, context) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const users = await listUsers();
  const target = users.find((item) => item.id === context.params.id);

  if (!target) {
    sendJson(res, 404, { message: 'User not found' });
    return;
  }

  sendJson(res, 200, { user: sanitizeUser(target) });
}

export async function handleAdminPostDetailApi(req, res, context) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const post = await getAdminPostById(context.params.id);

  if (!post) {
    sendJson(res, 404, { message: 'Post not found' });
    return;
  }

  sendJson(res, 200, { post });
}

export async function handleAdminCreatePostApi(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const payload = await readApiPayload(req, res);

  if (!payload) {
    return;
  }

  if (!validateApiCsrf(req, res, payload)) {
    return;
  }

  try {
    const created = await createPost({
      title: payload.title,
      tags: normalizeTags(payload.tags),
      status: payload.status || 'published',
      content: payload.content,
      author: user.username
    });
    const post = await getAdminPostById(created.id);

    await logSystemEvent({
      type: 'article_create',
      user: user.username,
      ip: getRequestIp(req),
      message: `API 创建文章: ${payload.title || created.id}`
    });

    sendJson(res, 201, { post });
  } catch (error) {
    sendJson(res, 400, { message: error.message || 'Failed to create post' });
  }
}

export async function handleAdminCreateUserApi(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const payload = await readApiPayload(req, res);

  if (!payload) {
    return;
  }

  if (!validateApiCsrf(req, res, payload)) {
    return;
  }

  try {
    const created = await createUser({
      username: payload.username,
      password: payload.password,
      email: payload.email,
      role: payload.role || 'admin'
    });

    await logSystemEvent({
      type: 'user_create',
      user: user.username,
      ip: getRequestIp(req),
      message: `API 创建管理员: ${created.username}`
    });

    sendJson(res, 201, { user: sanitizeUser(created) });
  } catch (error) {
    sendJson(res, 400, { message: error.message || 'Failed to create user' });
  }
}

export async function handleAdminUpdatePostApi(req, res, context) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const payload = await readApiPayload(req, res);

  if (!payload) {
    return;
  }

  if (!validateApiCsrf(req, res, payload)) {
    return;
  }

  try {
    const post = await updatePost(context.params.id, {
      title: payload.title,
      tags: normalizeTags(payload.tags),
      status: payload.status || 'draft',
      content: payload.content,
      author: user.username
    });

    await logSystemEvent({
      type: 'article_update',
      user: user.username,
      ip: getRequestIp(req),
      message: `API 更新文章: ${payload.title || context.params.id}`
    });

    sendJson(res, 200, { post });
  } catch (error) {
    const statusCode = error.message === 'Post not found' ? 404 : 400;
    sendJson(res, statusCode, { message: error.message || 'Failed to update post' });
  }
}

export async function handleAdminUpdateUserApi(req, res, context) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const payload = await readApiPayload(req, res);

  if (!payload) {
    return;
  }

  if (!validateApiCsrf(req, res, payload)) {
    return;
  }

  try {
    const updated = await updateUser(
      context.params.id,
      {
        email: payload.email,
        role: payload.role,
        password: payload.password
      },
      { actingUserId: user.id }
    );

    await logSystemEvent({
      type: 'user_update',
      user: user.username,
      ip: getRequestIp(req),
      message: `API 更新管理员: ${updated.username}`
    });

    sendJson(res, 200, { user: sanitizeUser(updated) });
  } catch (error) {
    const statusCode = error.message === 'User not found' ? 404 : 400;
    sendJson(res, statusCode, { message: error.message || 'Failed to update user' });
  }
}

export async function handleAdminDeletePostApi(req, res, context) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const payload = await readApiPayload(req, res, { allowEmpty: true });

  if (payload === null) {
    return;
  }

  if (!validateApiCsrf(req, res, payload || {})) {
    return;
  }

  try {
    const post = await getAdminPostById(context.params.id);

    if (!post) {
      sendJson(res, 404, { message: 'Post not found' });
      return;
    }

    await deletePost(context.params.id);

    await logSystemEvent({
      type: 'article_delete',
      user: user.username,
      ip: getRequestIp(req),
      message: `API 删除文章: ${post.title || context.params.id}`
    });

    sendJson(res, 200, { success: true, id: context.params.id });
  } catch (error) {
    sendJson(res, 400, { message: error.message || 'Failed to delete post' });
  }
}

export async function handleAdminDeleteUserApi(req, res, context) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const payload = await readApiPayload(req, res, { allowEmpty: true });

  if (payload === null) {
    return;
  }

  if (!validateApiCsrf(req, res, payload || {})) {
    return;
  }

  try {
    await deleteUser(context.params.id, { actingUserId: user.id });

    await logSystemEvent({
      type: 'user_delete',
      user: user.username,
      ip: getRequestIp(req),
      message: `API 删除管理员: ${context.params.id}`
    });

    sendJson(res, 200, { success: true, id: context.params.id });
  } catch (error) {
    const statusCode = error.message === 'User not found' ? 404 : 400;
    sendJson(res, statusCode, { message: error.message || 'Failed to delete user' });
  }
}

export async function handleAdminVisitorsApi(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const url = new URL(req.url || '/api/admin/analytics/visitors', `http://${req.headers.host || 'localhost'}`);
  const limit = Number.parseInt(url.searchParams.get('limit') || '50', 10);
  const pathPrefix = url.searchParams.get('path') || '';
  const statusCode = url.searchParams.get('status') || '';
  const visitors = await listAccessVisitors({ limit, pathPrefix, statusCode });

  sendJson(res, 200, {
    visitors,
    filters: {
      limit: Math.min(200, Math.max(1, limit || 50)),
      path: pathPrefix,
      status: statusCode
    }
  });
}

export async function handleAdminLogsApi(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const url = new URL(req.url || '/api/admin/logs', `http://${req.headers.host || 'localhost'}`);
  const date = url.searchParams.get('date') || '';
  const type = url.searchParams.get('type') || '';
  const logs = await listSystemLogs({ date, type });
  sendJson(res, 200, { logs, filters: { date, type } });
}

export async function handleAdminLogsExport(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const url = new URL(req.url || '/api/admin/logs/export', `http://${req.headers.host || 'localhost'}`);
  const date = url.searchParams.get('date') || '';
  const type = url.searchParams.get('type') || '';
  const csv = await exportSystemLogs({ date, type });
  const fileSuffix = [date || 'all', type || 'all'].join('-');

  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="system-logs-${fileSuffix}.csv"`
  });
  res.end(csv);
}

export async function handleAdminBackupsApi(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const backups = await listBackups();
  sendJson(res, 200, { backups });
}

export async function handleAdminBackupExport(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const url = new URL(req.url || '/api/admin/backup/export', `http://${req.headers.host || 'localhost'}`);
  const backupId = url.searchParams.get('id') || '';
  const exported = await exportBackupSnapshot(backupId);

  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': `attachment; filename="${exported.fileName}"`
  });
  res.end(exported.body);
}

export async function handleAdminRestoreBackupApi(req, res, context) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const payload = await readApiPayload(req, res, { allowEmpty: true });

  if (payload === null) {
    return;
  }

  if (!validateApiCsrf(req, res, payload || {})) {
    return;
  }

  try {
    const restored = await restoreBackupSnapshot(context.params.id);

    await logSystemEvent({
      type: 'backup_restore',
      user: user.username,
      ip: getRequestIp(req),
      message: `API 恢复备份: ${restored.id}`
    });

    sendJson(res, 200, { backup: restored });
  } catch (error) {
    sendJson(res, 400, { message: error.message || 'Failed to restore backup' });
  }
}

export async function handleAdminUpdateSettingsApi(req, res) {
  const user = await requireAdmin(req, res, { json: true });

  if (!user) {
    return;
  }

  const payload = await readApiPayload(req, res);

  if (!payload) {
    return;
  }

  if (!validateApiCsrf(req, res, payload)) {
    return;
  }

  try {
    const config = await updateSiteConfig(payload);

    await logSystemEvent({
      type: 'site_config_update',
      user: user.username,
      ip: getRequestIp(req),
      message: 'API 更新站点配置'
    });

    sendJson(res, 200, { config });
  } catch (error) {
    sendJson(res, 400, { message: error.message || 'Failed to update settings' });
  }
}

async function requireAdmin(req, res, { json = false } = {}) {
  const cookies = parseCookies(req.headers.cookie || '');
  const user = await getSessionUser(cookies.blog_session);

  if (!user) {
    if (json) {
      sendJson(res, 401, { message: 'Authentication required' });
      return null;
    }

    redirect(res, '/admin/login');
    return null;
  }

  return user;
}

function getCsrfContext(req) {
  const cookies = parseCookies(req.headers.cookie || '');

  if (cookies.blog_csrf) {
    return { token: cookies.blog_csrf, headers: {} };
  }

  const token = createCsrfToken();

  return {
    token,
    headers: {
      'Set-Cookie': serializeCookie('blog_csrf', token, {
        path: '/',
        sameSite: 'Lax',
        maxAge: 12 * 60 * 60
      })
    }
  };
}

async function validateCsrf(req, res, { user = null, login = false } = {}) {
  const cookies = parseCookies(req.headers.cookie || '');
  const form = await readFormBody(req);

  if (form._csrf && cookies.blog_csrf && form._csrf === cookies.blog_csrf) {
    req.formBody = form;
    return true;
  }

  if (login) {
    const csrf = getCsrfContext(req);
    sendHtml(
      res,
      403,
      renderAdminLayout({
        title: '管理员登录',
        body: renderLoginPage('表单已失效，请刷新页面后重试。', { username: form.username || '' }, csrf.token)
      }),
      csrf.headers
    );
    return false;
  }

  const csrf = getCsrfContext(req);
  sendHtml(
    res,
    403,
    renderAdminLayout({
      title: '请求被拒绝',
      user,
      body: '<section class="content-shell narrow"><div class="admin-panel"><p class="form-error">表单校验失败，请刷新后台页面后重试。</p></div></section>',
      csrfToken: csrf.token
    }),
    csrf.headers
  );
  return false;
}

function getRequestIp(req) {
  return req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
}

async function readApiPayload(req, res, { allowEmpty = false } = {}) {
  const contentType = req.headers['content-type'] || '';

  try {
    if (contentType.includes('application/json')) {
      return await readJsonBody(req);
    }

    if (contentType.includes('application/x-www-form-urlencoded')) {
      return await readFormBody(req);
    }

    if (allowEmpty) {
      return {};
    }

    sendJson(res, 415, { message: 'Unsupported content type' });
    return null;
  } catch (error) {
    sendJson(res, 400, { message: 'Invalid request body' });
    return null;
  }
}

function validateApiCsrf(req, res, payload = {}) {
  const cookies = parseCookies(req.headers.cookie || '');
  const headerToken = req.headers['x-csrf-token'];
  const bodyToken = payload._csrf;
  const token = headerToken || bodyToken;

  if (!token || !cookies.blog_csrf || token !== cookies.blog_csrf) {
    sendJson(res, 403, { message: 'CSRF token mismatch' });
    return false;
  }

  return true;
}

function normalizeTags(tags) {
  if (Array.isArray(tags)) {
    return tags;
  }

  if (typeof tags === 'string') {
    return tags.split(',');
  }

  return [];
}

function sanitizeUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email || '',
    role: user.role || 'admin',
    createdAt: user.createdAt,
    lastLogin: user.lastLogin || null
  };
}
