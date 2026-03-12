import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from './router.js';
import {
  handleArchiveApi,
  handleRssFeed,
  handleSitemapXml,
  renderArchivePage,
  renderHomePage,
  renderPostPage,
  renderTagPage,
  renderSearchPage,
  renderNotFoundPage,
  renderErrorPage
} from './controllers/siteController.js';
import {
  handleAdminCreatePost,
  handleAdminCreateUser,
  handleAdminCreateBackup,
  handleAdminDeleteUser,
  handleAdminLogin,
  handleAdminBackupExport,
  handleAdminBackupsApi,
  handleAdminDeletePost,
  handleAdminLogout,
  handleAdminChangePassword,
  handleAdminAnalyticsSummaryApi,
  handleAdminLogsApi,
  handleAdminLogsExport,
  handleAdminPostDetailApi,
  handleAdminPostsApi,
  handleAdminSettingsApi,
  handleAdminRestoreBackup,
  handleAdminRestoreBackupApi,
  handleAdminUpdateSettings,
  handleAdminUpdateSettingsApi,
  handleAdminUpdatePost,
  handleAdminUpdatePostApi,
  handleAdminUserDetailApi,
  handleAdminUsersApi,
  handleAdminUpdateUserApi,
  handleAdminVisitorsApi,
  handleAdminCreatePostApi,
  handleAdminCreateUserApi,
  handleAdminDeletePostApi,
  handleAdminDeleteUserApi,
  handleImageUpload,
  renderAdminAnalyticsPage,
  renderAdminBackupPage,
  renderAdminEditPostPage,
  renderAdminLoginPage,
  renderAdminLogsPage,
  renderAdminNewPostPage,
  renderAdminPostsPage,
  renderAdminSettingsPage,
  renderAdminUsersPage
} from './controllers/adminController.js';
import { startBackupScheduler } from './services/backupService.js';
import { logAccess } from './services/logService.js';
import { contentTypeForFile, sendHtml, sendJson } from './utils/http.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');

const router = new Router();

router.get('/', renderHomePage);
router.get('/archive', renderArchivePage);
router.get('/rss.xml', handleRssFeed);
router.get('/sitemap.xml', handleSitemapXml);
router.get('/post/:id', renderPostPage);
router.get('/tag/:tagName', renderTagPage);
router.get('/search', renderSearchPage);
router.get('/admin/login', renderAdminLoginPage);
router.post('/admin/login', handleAdminLogin);
router.post('/admin/logout', handleAdminLogout);
router.get('/admin/posts', renderAdminPostsPage);
router.get('/admin/analytics', renderAdminAnalyticsPage);
router.get('/admin/logs', renderAdminLogsPage);
router.get('/admin/users', renderAdminUsersPage);
router.get('/admin/settings', renderAdminSettingsPage);
router.get('/admin/backup', renderAdminBackupPage);
router.get('/admin/post/new', renderAdminNewPostPage);
router.get('/admin/post/edit/:id', renderAdminEditPostPage);
router.post('/admin/post', handleAdminCreatePost);
router.post('/admin/post/:id', handleAdminUpdatePost);
router.post('/admin/post/:id/delete', handleAdminDeletePost);
router.post('/admin/user', handleAdminCreateUser);
router.post('/admin/user/:id/delete', handleAdminDeleteUser);
router.post('/admin/user/password', handleAdminChangePassword);
router.post('/admin/settings', handleAdminUpdateSettings);
router.post('/admin/backup/create', handleAdminCreateBackup);
router.post('/admin/backup/:id/restore', handleAdminRestoreBackup);
router.post('/api/upload', handleImageUpload);
router.get('/api/admin/posts', handleAdminPostsApi);
router.get('/api/admin/post/:id', handleAdminPostDetailApi);
router.post('/api/admin/post', handleAdminCreatePostApi);
router.put('/api/admin/post/:id', handleAdminUpdatePostApi);
router.delete('/api/admin/post/:id', handleAdminDeletePostApi);
router.get('/api/admin/users', handleAdminUsersApi);
router.get('/api/admin/user/:id', handleAdminUserDetailApi);
router.post('/api/admin/user', handleAdminCreateUserApi);
router.put('/api/admin/user/:id', handleAdminUpdateUserApi);
router.delete('/api/admin/user/:id', handleAdminDeleteUserApi);
router.get('/api/admin/analytics/summary', handleAdminAnalyticsSummaryApi);
router.get('/api/admin/analytics/visitors', handleAdminVisitorsApi);
router.get('/api/admin/logs', handleAdminLogsApi);
router.get('/api/admin/logs/export', handleAdminLogsExport);
router.get('/api/admin/settings', handleAdminSettingsApi);
router.get('/api/admin/backups', handleAdminBackupsApi);
router.get('/api/admin/backup/export', handleAdminBackupExport);
router.post('/api/admin/backup/:id/restore', handleAdminRestoreBackupApi);
router.put('/api/admin/settings', handleAdminUpdateSettingsApi);

router.get('/api/posts', async (req, res, context) => {
  const page = Number.parseInt(context.url.searchParams.get('page') || '1', 10);
  const limit = Number.parseInt(context.url.searchParams.get('limit') || '10', 10);
  const { listPosts } = await import('./services/postService.js');
  const payload = await listPosts({ page, limit });
  sendJson(res, 200, payload);
});

router.get('/api/post/:id', async (_req, res, context) => {
  const { getPostById } = await import('./services/postService.js');
  const post = await getPostById(context.params.id);

  if (!post) {
    sendJson(res, 404, { message: 'Post not found' });
    return;
  }

  sendJson(res, 200, { post });
});

router.get('/api/posts/tag/:tagName', async (_req, res, context) => {
  const { listPostsByTag } = await import('./services/postService.js');
  const payload = await listPostsByTag(context.params.tagName);
  sendJson(res, 200, payload);
});

router.get('/api/search', async (_req, res, context) => {
  const { searchPosts } = await import('./services/postService.js');
  const q = context.url.searchParams.get('q') || '';
  const payload = await searchPosts(q);
  sendJson(res, 200, payload);
});

router.get('/api/archive', handleArchiveApi);

router.get('/admin/:section', async (_req, res, context) => {
  sendHtml(
    res,
    404,
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>未找到后台页面</title><body style="font-family:sans-serif;padding:40px;"><h1>未找到后台页面</h1><p>后台路由 <code>/admin/${context.params.section}</code> 还未实现。</p></body></html>`
  );
});

const server = http.createServer(async (req, res) => {
  const start = Date.now();

  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (url.pathname.startsWith('/public/')) {
      await serveStaticAsset(url.pathname, res);
      return;
    }

    if (url.pathname.startsWith('/uploads/')) {
      await serveStaticAsset(url.pathname, res, path.join(rootDir, 'data', 'uploads'));
      return;
    }

    const handled = await router.handle(req, res, url);

    if (!handled) {
      sendHtml(res, 404, await renderNotFoundPage());
    }
  } catch (error) {
    console.error(error);
    sendHtml(res, 500, await renderErrorPage());
  } finally {
    const pathname = (() => {
      try {
        return new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
      } catch {
        return req.url || '/';
      }
    })();

    await logAccess(req, pathname, res.statusCode || 500, Date.now() - start);
  }
});

const port = Number.parseInt(process.env.PORT || '3000', 10);

startBackupScheduler();

server.listen(port, () => {
  console.log(`Blog server listening on http://localhost:${port}`);
});

async function serveStaticAsset(requestPath, res, baseDir = publicDir) {
  const relativePath = requestPath.replace(/^\/+/, '');
  const assetPath = path.join(baseDir, relativePath.replace(/^[^/]+\//, ''));
  const normalized = path.normalize(assetPath);

  if (!normalized.startsWith(baseDir)) {
    sendHtml(res, 403, 'Forbidden');
    return;
  }

  try {
    const data = await fs.readFile(normalized);
    res.writeHead(200, {
      'Content-Type': contentTypeForFile(normalized),
      'Cache-Control': 'public, max-age=300'
    });
    res.end(data);
  } catch {
    sendHtml(res, 404, 'Not Found');
  }
}
