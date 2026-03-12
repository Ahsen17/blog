import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSimpleMarkdown } from '../utils/markdown.js';
import { getSiteConfig } from './siteConfigService.js';
import { createPostId } from '../utils/security.js';
import { runSerialized, writeJsonAtomic, writeFileAtomic } from '../utils/fileStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const dataDir = path.join(rootDir, 'data');
const postsDir = path.join(dataDir, 'posts');
const postIndexPath = path.join(postsDir, 'index.json');
const postStoreLockKey = 'post-store';

export async function getPostsOverview() {
  const [siteConfig, index] = await Promise.all([getSiteConfig(), readPostIndex()]);
  const publishedPosts = getPublishedPosts(index.posts);

  return {
    site: siteConfig.site,
    seo: siteConfig.seo,
    theme: siteConfig.theme,
    posts: publishedPosts.slice(0, siteConfig.site.postsPerPage),
    hotPosts: publishedPosts.slice(0, 3),
    tags: index.tags || {}
  };
}

export async function listPosts({ page = 1, limit = 10 } = {}) {
  const index = await readPostIndex();
  const publishedPosts = getPublishedPosts(index.posts);
  const start = (Math.max(page, 1) - 1) * limit;

  return {
    posts: publishedPosts.slice(start, start + limit),
    total: publishedPosts.length,
    page,
    limit
  };
}

export async function listAllPosts() {
  const index = await readPostIndex();
  return {
    posts: [...index.posts].sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime())
  };
}

export async function listAdminPosts({ query = '', status = 'all' } = {}) {
  const index = await readPostIndex();
  const keyword = query.trim().toLowerCase();
  const filtered = [...index.posts]
    .filter((post) => {
      if (status !== 'all' && post.status !== status) {
        return false;
      }

      if (!keyword) {
        return true;
      }

      const haystack = `${post.title} ${(post.excerpt || '')} ${(post.tags || []).join(' ')}`.toLowerCase();
      return haystack.includes(keyword);
    })
    .sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime());

  return { posts: filtered, query, status };
}

export async function getPostById(id) {
  return getPostDetailById(id, { includeDrafts: false });
}

export async function getAdminPostById(id) {
  return getPostDetailById(id, { includeDrafts: true });
}

export async function listPostsByTag(tagName) {
  const index = await readPostIndex();
  const posts = getPublishedPosts(index.posts).filter((post) => (post.tags || []).includes(tagName));
  return { posts, tagName };
}

export async function searchPosts(query) {
  const keyword = query.trim().toLowerCase();

  if (!keyword) {
    return { posts: [], query };
  }

  const index = await readPostIndex();
  const matched = [];

  for (const post of getPublishedPosts(index.posts)) {
    const content = await readPostContent(post.filePath);
    const matchedSnippet = createHighlightedSnippet(content, keyword);
    const haystack = `${post.title} ${(post.excerpt || '')} ${(post.tags || []).join(' ')} ${content}`.toLowerCase();

    if (!haystack.includes(keyword)) {
      continue;
    }

    matched.push({
      ...post,
      matchedSnippet: matchedSnippet || highlightText(post.excerpt || '', keyword)
    });
  }

  return { posts: matched, query };
}

export async function getArchiveOverview() {
  const [siteConfig, index] = await Promise.all([getSiteConfig(), readPostIndex()]);
  const groups = buildArchiveGroups(getPublishedPosts(index.posts));

  return {
    site: siteConfig.site,
    seo: siteConfig.seo,
    theme: siteConfig.theme,
    totalPosts: groups.reduce((sum, group) => sum + group.count, 0),
    totalMonths: groups.length,
    groups
  };
}

export async function createPost({ title, tags, content, author = 'admin', status = 'published' }) {
  const normalizedTitle = (title || '').trim();
  const normalizedContent = (content || '').trim();
  const normalizedTags = (tags || [])
    .map((tag) => tag.trim())
    .filter(Boolean);

  if (!normalizedTitle || !normalizedContent) {
    throw new Error('Title and content are required');
  }

  const now = new Date();
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const datePart = now.toISOString().slice(0, 10);
  const postId = createPostId(normalizedTitle);
  const fileName = `${datePart}-${postId}.md`;
  const relativePath = path.join(year, month, fileName);
  const absolutePath = path.join(postsDir, relativePath);
  const frontMatter = [
    '---',
    `id: ${postId}`,
    `title: ${normalizedTitle}`,
    `date: ${now.toISOString()}`,
    `tags: [${normalizedTags.join(', ')}]`,
    `status: ${status}`,
    `author: ${author}`,
    'views: 0',
    '---',
    '',
    normalizedContent,
    ''
  ].join('\n');

  await runSerialized(postStoreLockKey, async () => {
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await writeFileAtomic(absolutePath, frontMatter);

    const index = await readPostIndex();
    index.posts.unshift({
      id: postId,
      title: normalizedTitle,
      date: now.toISOString(),
      tags: normalizedTags,
      status,
      author,
      filePath: relativePath,
      views: 0,
      excerpt: createExcerpt(normalizedContent)
    });
    index.tags = rebuildTags(index.posts);
    index.lastUpdate = now.toISOString();

    await writeJsonAtomic(postIndexPath, index);
  });

  return {
    id: postId,
    filePath: relativePath
  };
}

export async function updatePost(id, updates = {}) {
  return runSerialized(postStoreLockKey, async () => {
    const index = await readPostIndex();
    const postIndex = index.posts.findIndex((item) => item.id === id);

    if (postIndex === -1) {
      throw new Error('Post not found');
    }

    const current = index.posts[postIndex];
    const detail = await getAdminPostById(id);

    if (!detail) {
      throw new Error('Post content not found');
    }

    const normalizedTitle = (updates.title || '').trim();
    const normalizedContent = (updates.content || '').trim();
    const normalizedTags = (updates.tags || [])
      .map((tag) => tag.trim())
      .filter(Boolean);
    const nextStatus = updates.status || current.status || 'draft';

    if (!normalizedTitle || !normalizedContent) {
      throw new Error('Title and content are required');
    }

    const meta = {
      id: current.id,
      title: normalizedTitle,
      date: current.date,
      tags: normalizedTags,
      status: nextStatus,
      author: current.author || updates.author || 'admin',
      views: Number(current.views || 0)
    };
    const frontMatter = stringifyFrontMatter(meta, normalizedContent);
    const absolutePath = path.join(postsDir, current.filePath);

    await writeFileAtomic(absolutePath, frontMatter);

    index.posts[postIndex] = {
      ...current,
      title: normalizedTitle,
      tags: normalizedTags,
      status: nextStatus,
      author: meta.author,
      excerpt: createExcerpt(normalizedContent)
    };
    index.tags = rebuildTags(index.posts);
    index.lastUpdate = new Date().toISOString();

    await writeJsonAtomic(postIndexPath, index);

    return {
      ...detail,
      ...index.posts[postIndex],
      content: normalizedContent
    };
  });
}

export async function deletePost(id) {
  await runSerialized(postStoreLockKey, async () => {
    const index = await readPostIndex();
    const post = index.posts.find((item) => item.id === id);

    if (!post) {
      throw new Error('Post not found');
    }

    const nextPosts = index.posts.filter((item) => item.id !== id);

    try {
      await fs.unlink(path.join(postsDir, post.filePath));
    } catch (error) {
      if (error && error.code !== 'ENOENT') {
        throw error;
      }
    }

    index.posts = nextPosts;
    index.tags = rebuildTags(index.posts);
    index.lastUpdate = new Date().toISOString();

    await writeJsonAtomic(postIndexPath, index);
  });
}

async function getPostDetailById(id, { includeDrafts = false } = {}) {
  const index = await readPostIndex();
  const publishedPosts = getPublishedPosts(index.posts);
  const postMeta = index.posts.find((item) => item.id === id && (includeDrafts || item.status === 'published'));

  if (!postMeta) {
    return null;
  }

  const fullPath = path.join(postsDir, postMeta.filePath);
  const raw = await fs.readFile(fullPath, 'utf8');
  const parsed = parseFrontMatter(raw);
  const html = parseSimpleMarkdown(parsed.content);

  return {
    ...postMeta,
    ...parsed.meta,
    views: Number(parsed.meta.views || postMeta.views || 0),
    html,
    content: parsed.content,
    excerpt: createExcerpt(parsed.content),
    navigation: includeDrafts ? null : buildPostNavigation(publishedPosts, id)
  };
}

async function readPostIndex() {
  const raw = await fs.readFile(postIndexPath, 'utf8');
  const index = JSON.parse(raw);

  index.posts = await Promise.all(
    index.posts.map(async (post) => ({
      ...post,
      excerpt: post.excerpt || (await readPostExcerpt(post.filePath))
    }))
  );

  return index;
}

async function readPostExcerpt(filePath) {
  const raw = await fs.readFile(path.join(postsDir, filePath), 'utf8');
  const parsed = parseFrontMatter(raw);
  return createExcerpt(parsed.content);
}

async function readPostContent(filePath) {
  const raw = await fs.readFile(path.join(postsDir, filePath), 'utf8');
  const parsed = parseFrontMatter(raw);
  return parsed.content;
}

function getPublishedPosts(posts) {
  return [...posts]
    .filter((post) => post.status === 'published')
    .sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime());
}

function buildPostNavigation(posts, currentId) {
  const index = posts.findIndex((post) => post.id === currentId);

  if (index === -1) {
    return null;
  }

  return {
    next: posts[index - 1] ? pickPostLink(posts[index - 1]) : null,
    previous: posts[index + 1] ? pickPostLink(posts[index + 1]) : null
  };
}

function pickPostLink(post) {
  return {
    id: post.id,
    title: post.title,
    date: post.date
  };
}

function buildArchiveGroups(posts) {
  const groups = new Map();

  for (const post of posts) {
    const date = new Date(post.date);
    const year = String(date.getUTCFullYear());
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const key = `${year}-${month}`;

    if (!groups.has(key)) {
      groups.set(key, {
        key,
        year,
        month,
        label: `${year} 年 ${month} 月`,
        count: 0,
        posts: []
      });
    }

    const group = groups.get(key);
    group.count += 1;
    group.posts.push(post);
  }

  return [...groups.values()];
}

function parseFrontMatter(raw) {
  if (!raw.startsWith('---')) {
    return { meta: {}, content: raw };
  }

  const parts = raw.split('---');
  const frontMatter = parts[1] || '';
  const content = parts.slice(2).join('---').trim();
  const meta = {};

  frontMatter
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const separatorIndex = line.indexOf(':');

      if (separatorIndex === -1) {
        return;
      }

      const key = line.slice(0, separatorIndex).trim();
      const value = line.slice(separatorIndex + 1).trim();

      if (value.startsWith('[') && value.endsWith(']')) {
        meta[key] = value
          .slice(1, -1)
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
        return;
      }

      meta[key] = value;
    });

  return { meta, content };
}

function stringifyFrontMatter(meta, content) {
  return [
    '---',
    `id: ${meta.id}`,
    `title: ${meta.title}`,
    `date: ${meta.date}`,
    `tags: [${(meta.tags || []).join(', ')}]`,
    `status: ${meta.status}`,
    `author: ${meta.author}`,
    `views: ${meta.views || 0}`,
    '---',
    '',
    content.trim(),
    ''
  ].join('\n');
}

function createExcerpt(content) {
  return content.replace(/[#>*`-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
}

function highlightText(text, keyword) {
  if (!text) {
    return '';
  }

  const normalizedKeyword = String(keyword || '').trim();

  if (!normalizedKeyword) {
    return text;
  }

  const pattern = new RegExp(`(${escapeRegExp(normalizedKeyword)})`, 'ig');
  return text.replace(pattern, '<mark>$1</mark>');
}

function createHighlightedSnippet(content, keyword) {
  const normalized = String(content || '').replace(/\s+/g, ' ').trim();
  const lower = normalized.toLowerCase();
  const index = lower.indexOf(keyword);

  if (index === -1) {
    return '';
  }

  const start = Math.max(0, index - 48);
  const end = Math.min(normalized.length, index + keyword.length + 72);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < normalized.length ? '...' : '';
  return `${prefix}${highlightText(normalized.slice(start, end), keyword)}${suffix}`;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function rebuildTags(posts) {
  return posts.reduce((tags, post) => {
    for (const tag of post.tags || []) {
      tags[tag] = (tags[tag] || 0) + 1;
    }
    return tags;
  }, {});
}
