import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonFile, runSerialized, writeJsonAtomic } from '../utils/fileStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const configPath = path.join(rootDir, 'data', 'config', 'site.json');
const configLockKey = 'site-config';

const defaultConfig = {
  site: {
    title: 'Canvas Log',
    description: '围绕 Node.js、设计系统与个人创作流程的精致博客。',
    author: 'admin',
    url: 'http://localhost:3000',
    postsPerPage: 10
  },
  seo: {
    keywords: 'Node.js, 博客, 设计, Markdown',
    ogImage: ''
  },
  theme: {
    name: 'amber'
  },
  security: {
    sessionTimeout: 43200,
    maxLoginAttempts: 5
  },
  upload: {
    maxFileSize: 5242880,
    allowedTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
  }
};

export async function getSiteConfig() {
  const config = await readJsonFile(configPath, defaultConfig);
  return mergeConfig(config);
}

export async function updateSiteConfig(updates = {}) {
  const normalized = normalizeConfigUpdates(updates);

  return runSerialized(configLockKey, async () => {
    const current = await getSiteConfig();
    const next = mergeConfig({
      ...current,
      site: {
        ...current.site,
        ...normalized.site
      },
      seo: {
        ...current.seo,
        ...normalized.seo
      },
      theme: {
        ...current.theme,
        ...normalized.theme
      },
      security: {
        ...current.security,
        ...normalized.security
      },
      upload: {
        ...current.upload,
        ...normalized.upload
      }
    });

    await writeJsonAtomic(configPath, next);
    return next;
  });
}

function mergeConfig(config) {
  return {
    ...defaultConfig,
    ...config,
    site: {
      ...defaultConfig.site,
      ...(config.site || {})
    },
    seo: {
      ...defaultConfig.seo,
      ...(config.seo || {})
    },
    theme: {
      ...defaultConfig.theme,
      ...(config.theme || {})
    },
    security: {
      ...defaultConfig.security,
      ...(config.security || {})
    },
    upload: {
      ...defaultConfig.upload,
      ...(config.upload || {})
    }
  };
}

function normalizeConfigUpdates(updates) {
  const site = updates.site || updates;
  const seo = updates.seo || {};
  const theme = updates.theme || {};
  const security = updates.security || updates;
  const upload = updates.upload || updates;

  const title = String(site.title || '').trim();
  const description = String(site.description || '').trim();
  const author = String(site.author || '').trim();
  const url = String(site.url || '').trim();
  const postsPerPage = Number.parseInt(String(site.postsPerPage || ''), 10);
  const keywords = String(seo.keywords || '').trim();
  const ogImage = String(seo.ogImage || '').trim();
  const themeName = String(theme.name || site.themeName || '').trim() || 'amber';
  const sessionTimeout = Number.parseInt(String(security.sessionTimeout || ''), 10);
  const maxLoginAttempts = Number.parseInt(String(security.maxLoginAttempts || ''), 10);
  const maxFileSize = normalizeMaxFileSize(upload);
  const allowedTypes = normalizeAllowedTypes(upload.allowedTypes);

  if (!title || !description || !author || !url) {
    throw new Error('站点标题、描述、作者和站点地址不能为空');
  }

  if (!/^https?:\/\//i.test(url)) {
    throw new Error('站点地址必须以 http:// 或 https:// 开头');
  }

  if (!Number.isInteger(postsPerPage) || postsPerPage < 1 || postsPerPage > 50) {
    throw new Error('每页文章数量必须是 1 到 50 之间的整数');
  }

  if (themeName !== 'amber' && themeName !== 'graphite') {
    throw new Error('不支持的主题');
  }

  if (ogImage && !/^https?:\/\//i.test(ogImage) && !ogImage.startsWith('/')) {
    throw new Error('OG 图片地址必须是完整 URL 或站内路径');
  }

  if (!Number.isInteger(sessionTimeout) || sessionTimeout < 300 || sessionTimeout > 604800) {
    throw new Error('会话时长必须是 300 到 604800 秒之间的整数');
  }

  if (!Number.isInteger(maxLoginAttempts) || maxLoginAttempts < 1 || maxLoginAttempts > 20) {
    throw new Error('最大登录失败次数必须是 1 到 20 之间的整数');
  }

  if (!Number.isInteger(maxFileSize) || maxFileSize < 1024 * 1024 || maxFileSize > 20 * 1024 * 1024) {
    throw new Error('上传大小限制必须是 1MB 到 20MB 之间');
  }

  if (!allowedTypes.length) {
    throw new Error('至少保留一种上传图片格式');
  }

  return {
    site: {
      title,
      description,
      author,
      url,
      postsPerPage
    },
    seo: {
      keywords,
      ogImage
    },
    theme: {
      name: themeName
    },
    security: {
      sessionTimeout,
      maxLoginAttempts
    },
    upload: {
      maxFileSize,
      allowedTypes
    }
  };
}

function normalizeMaxFileSize(upload) {
  if (upload.maxFileSize != null && upload.maxFileSize !== '') {
    return Number.parseInt(String(upload.maxFileSize), 10);
  }

  const maxFileSizeMb = Number.parseFloat(String(upload.maxFileSizeMb || ''));

  if (Number.isFinite(maxFileSizeMb)) {
    return Math.round(maxFileSizeMb * 1024 * 1024);
  }

  return NaN;
}

function normalizeAllowedTypes(rawValue) {
  const supportedTypes = new Set(defaultConfig.upload.allowedTypes);
  const values = Array.isArray(rawValue)
    ? rawValue
    : String(rawValue || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);

  if (values.some((item) => !supportedTypes.has(item))) {
    throw new Error('上传格式仅支持 JPEG、PNG、GIF、WebP');
  }

  return values;
}
