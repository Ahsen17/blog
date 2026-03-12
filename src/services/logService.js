import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const accessLogDir = path.join(rootDir, 'data', 'logs', 'access');
const systemLogDir = path.join(rootDir, 'data', 'logs', 'system');

export async function logAccess(req, pathname, statusCode, durationMs) {
  const today = new Date().toISOString().slice(0, 10);
  const logPath = path.join(accessLogDir, `${today}.log`);
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
  const userAgent = req.headers['user-agent'] || 'unknown';
  const referer = req.headers.referer || req.headers.referrer || '-';
  const line = `${new Date().toISOString()} | ${ip} | ${req.method || 'GET'} ${pathname} | ${statusCode} | ${durationMs}ms | ${userAgent} | ${referer}\n`;

  try {
    await fs.mkdir(accessLogDir, { recursive: true });
    await fs.appendFile(logPath, line, 'utf8');
  } catch (error) {
    console.error('Failed to write access log', error);
  }
}

export async function logSystemEvent(event) {
  const today = new Date().toISOString().slice(0, 10);
  const logPath = path.join(systemLogDir, `${today}.log`);
  const line = `${JSON.stringify({
    timestamp: new Date().toISOString(),
    level: event.level || 'info',
    type: event.type || 'system',
    user: event.user || 'system',
    ip: event.ip || 'unknown',
    message: event.message || ''
  })}\n`;

  try {
    await fs.mkdir(systemLogDir, { recursive: true });
    await fs.appendFile(logPath, line, 'utf8');
  } catch (error) {
    console.error('Failed to write system log', error);
  }
}

export async function listSystemLogs({ date = '', type = '' } = {}) {
  const files = await listLogFiles(systemLogDir);
  const matchedFiles = date ? files.filter((file) => file === `${date}.log`) : files;
  const rows = [];

  for (const file of matchedFiles) {
    const raw = await fs.readFile(path.join(systemLogDir, file), 'utf8');

    for (const line of raw.split('\n').filter(Boolean)) {
      try {
        const entry = JSON.parse(line);

        if (type && entry.type !== type) {
          continue;
        }

        rows.push(entry);
      } catch {
        continue;
      }
    }
  }

  rows.sort((left, right) => new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime());
  return rows;
}

export async function exportSystemLogs({ date = '', type = '' } = {}) {
  const logs = await listSystemLogs({ date, type });
  const header = ['timestamp', 'level', 'type', 'user', 'ip', 'message'];
  const rows = logs.map((log) => [log.timestamp, log.level || 'info', log.type, log.user, log.ip, log.message || '']);
  return [header, ...rows]
    .map((columns) => columns.map((value) => escapeCsv(value)).join(','))
    .join('\n');
}

export async function getAnalyticsSummary() {
  const records = await readAccessRecords();
  const { posts } = await import('./postService.js').then((module) => module.listAllPosts());
  const postMap = new Map(posts.map((post) => [post.id, post]));

  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const summary = {
    todayViews: 0,
    weekViews: 0,
    monthViews: 0,
    uniqueVisitors: new Set(),
    topPosts: new Map(),
    recentVisitors: [],
    trend: new Map(),
    statusCodes: new Map(),
    referrers: new Map(),
    referrerTypes: new Map()
  };

  for (let offset = 13; offset >= 0; offset -= 1) {
    const date = new Date(now - offset * dayMs).toISOString().slice(0, 10);
    summary.trend.set(date, 0);
  }

  for (const record of records) {
    const timestamp = new Date(record.timestamp).getTime();
    const age = now - timestamp;
    const isPageView = record.path.startsWith('/post/') || record.path === '/' || record.path.startsWith('/tag/') || record.path.startsWith('/search');
    const dateKey = record.timestamp.slice(0, 10);

    if (age <= dayMs) {
      summary.todayViews += 1;
    }

    if (age <= 7 * dayMs) {
      summary.weekViews += 1;
    }

    if (age <= 30 * dayMs) {
      summary.monthViews += 1;
    }

    if (isPageView) {
      summary.uniqueVisitors.add(record.ip);

      const currentCount = summary.topPosts.get(record.path) || 0;
      summary.topPosts.set(record.path, currentCount + 1);
    }

    if (summary.trend.has(dateKey)) {
      summary.trend.set(dateKey, (summary.trend.get(dateKey) || 0) + 1);
    }

    summary.statusCodes.set(record.statusCode, (summary.statusCodes.get(record.statusCode) || 0) + 1);

    if (isPageView) {
      const source = normalizeReferrer(record.referer);
      summary.referrers.set(source, (summary.referrers.get(source) || 0) + 1);
      const sourceType = classifyReferrer(record.referer, record.path);
      summary.referrerTypes.set(sourceType, (summary.referrerTypes.get(sourceType) || 0) + 1);
    }

    summary.recentVisitors.push(record);
  }

  return {
    todayViews: summary.todayViews,
    weekViews: summary.weekViews,
    monthViews: summary.monthViews,
    uniqueVisitors: summary.uniqueVisitors.size,
    topPosts: [...summary.topPosts.entries()]
      .map(([pathName, views]) => ({
        path: pathName,
        views,
        title: resolvePathTitle(pathName, postMap)
      }))
      .sort((left, right) => right.views - left.views)
      .slice(0, 5),
    trend: [...summary.trend.entries()].map(([date, views]) => ({ date, views })),
    statusCodes: [...summary.statusCodes.entries()]
      .map(([statusCode, count]) => ({ statusCode: Number(statusCode), count }))
      .sort((left, right) => right.count - left.count),
    referrers: [...summary.referrers.entries()]
      .map(([source, count]) => ({ source, count }))
      .sort((left, right) => right.count - left.count)
      .slice(0, 8),
    referrerTypes: [...summary.referrerTypes.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((left, right) => right.count - left.count),
    recentVisitors: summary.recentVisitors
      .sort((left, right) => new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime())
      .slice(0, 20)
  };
}

export async function listAccessVisitors({ limit = 50, pathPrefix = '', statusCode = '' } = {}) {
  const records = await readAccessRecords();
  const normalizedLimit = Math.min(200, Math.max(1, Number(limit) || 50));

  return records
    .filter((record) => {
      if (pathPrefix && !record.path.startsWith(pathPrefix)) {
        return false;
      }

      if (statusCode && String(record.statusCode) !== String(statusCode)) {
        return false;
      }

      return true;
    })
    .sort((left, right) => new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime())
    .slice(0, normalizedLimit);
}

async function readAccessRecords() {
  const files = await listLogFiles(accessLogDir);
  const records = [];

  for (const file of files) {
    const raw = await fs.readFile(path.join(accessLogDir, file), 'utf8');
    const lines = raw.split('\n').filter(Boolean);

    for (const line of lines) {
      const record = parseAccessLogLine(line);

      if (record) {
        records.push(record);
      }
    }
  }

  return records;
}

async function listLogFiles(directory) {
  try {
    const files = await fs.readdir(directory);
    return files.filter((file) => file.endsWith('.log')).sort().reverse();
  } catch {
    return [];
  }
}

function parseAccessLogLine(line) {
  const match = line.match(/^(.*?) \| (.*?) \| ([A-Z]+) (.*?) \| (\d{3}) \| (\d+)ms \| (.*?)(?: \| (.*))?$/);

  if (!match) {
    return null;
  }

  return {
    timestamp: match[1],
    ip: match[2],
    method: match[3],
    path: match[4],
    statusCode: Number(match[5]),
    durationMs: Number(match[6]),
    userAgent: match[7],
    referer: match[8] || '-'
  };
}

function resolvePathTitle(pathName, postMap) {
  if (pathName === '/') {
    return '首页';
  }

  if (pathName.startsWith('/search')) {
    return '搜索页';
  }

  if (pathName.startsWith('/tag/')) {
    return `标签页 ${decodeURIComponent(pathName.slice('/tag/'.length))}`;
  }

  if (pathName.startsWith('/post/')) {
    const postId = pathName.slice('/post/'.length);
    return postMap.get(postId)?.title || postId;
  }

  return pathName;
}

function normalizeReferrer(referer = '-') {
  if (!referer || referer === '-') {
    return '直接访问';
  }

  try {
    return new URL(referer).host || '未知来源';
  } catch {
    return '未知来源';
  }
}

function classifyReferrer(referer = '-', requestPath = '') {
  if (!referer || referer === '-') {
    return '直接访问';
  }

  try {
    const referrerUrl = new URL(referer);
    const host = referrerUrl.host.toLowerCase();

    if (host.includes('localhost') || (referrerUrl.pathname && referrerUrl.pathname === requestPath)) {
      return '站内跳转';
    }

    if (/(google|bing|baidu|duckduckgo|yahoo|sogou|so\.com)/.test(host)) {
      return '搜索引擎';
    }

    if (/(twitter|x\.com|facebook|instagram|linkedin|weibo|zhihu)/.test(host)) {
      return '社交平台';
    }

    return '外部链接';
  } catch {
    return '未知来源';
  }
}

function escapeCsv(value) {
  const text = String(value ?? '');
  return `"${text.replaceAll('"', '""')}"`;
}
