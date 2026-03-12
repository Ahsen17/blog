import crypto from 'node:crypto';

export function hashPassword(password, salt, iterations = 120000) {
  return crypto.pbkdf2Sync(password, salt, iterations, 64, 'sha512').toString('hex');
}

export function timingSafeEqual(left, right) {
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

export function createSessionToken() {
  return crypto.randomBytes(24).toString('hex');
}

export function createCsrfToken() {
  return crypto.randomBytes(24).toString('hex');
}

export function createPasswordSalt() {
  return crypto.randomBytes(16).toString('hex');
}

export function createUserId(username = 'user') {
  const slug = username
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');

  return `${slug || 'user'}-${crypto.randomBytes(3).toString('hex')}`;
}

export function createPostId(title) {
  const slug = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');

  const suffix = crypto.randomBytes(3).toString('hex');
  return `${slug || 'post'}-${suffix}`;
}
