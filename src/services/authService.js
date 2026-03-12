import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPasswordSalt, createSessionToken, createUserId, hashPassword, timingSafeEqual } from '../utils/security.js';
import { readJsonFile, runSerialized, writeJsonAtomic } from '../utils/fileStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const usersPath = path.join(rootDir, 'data', 'users', 'users.json');
const sessionsPath = path.join(rootDir, 'data', 'users', 'sessions.json');
const siteConfigPath = path.join(rootDir, 'data', 'config', 'site.json');
const loginAttempts = new Map();
const loginAttemptWindowMs = 15 * 60 * 1000;
const loginLockoutMs = 15 * 60 * 1000;
const authStoreLockKey = 'auth-store';

export async function authenticateUser(username, password) {
  const userStore = await readJson(usersPath, { users: [] });
  const user = userStore.users.find((item) => item.username === username);

  if (!user) {
    return null;
  }

  const computed = hashPassword(password, user.passwordSalt, user.passwordIterations);

  if (!timingSafeEqual(computed, user.passwordHash)) {
    return null;
  }

  await touchUserLastLogin(user.id);
  return {
    ...user,
    lastLogin: new Date().toISOString()
  };
}

export async function ensureLoginAllowed({ username, ipAddress }) {
  const siteConfig = await readJson(siteConfigPath, {});
  const maxAttempts = Math.max(1, Number(siteConfig.security?.maxLoginAttempts || 5));
  const state = getLoginAttemptState(createAttemptKey(username, ipAddress));

  if (state.lockedUntil && state.lockedUntil > Date.now()) {
    const error = new Error('Too many failed login attempts');
    error.code = 'LOGIN_THROTTLED';
    error.retryAfter = Math.ceil((state.lockedUntil - Date.now()) / 1000);
    error.remainingAttempts = 0;
    throw error;
  }

  return {
    maxAttempts,
    remainingAttempts: Math.max(0, maxAttempts - state.failures)
  };
}

export async function recordLoginFailure({ username, ipAddress }) {
  const siteConfig = await readJson(siteConfigPath, {});
  const maxAttempts = Math.max(1, Number(siteConfig.security?.maxLoginAttempts || 5));
  const key = createAttemptKey(username, ipAddress);
  const now = Date.now();
  const current = getLoginAttemptState(key);
  const failures = current.firstFailureAt && now - current.firstFailureAt <= loginAttemptWindowMs ? current.failures + 1 : 1;
  const nextState = {
    failures,
    firstFailureAt: failures === 1 ? now : current.firstFailureAt || now,
    lockedUntil: failures >= maxAttempts ? now + loginLockoutMs : 0
  };

  loginAttempts.set(key, nextState);

  return {
    maxAttempts,
    remainingAttempts: Math.max(0, maxAttempts - failures),
    lockedUntil: nextState.lockedUntil || null
  };
}

export function clearLoginFailures({ username, ipAddress }) {
  loginAttempts.delete(createAttemptKey(username, ipAddress));
}

export async function createSession(user) {
  const siteConfig = await readJson(siteConfigPath, {});
  const sessionToken = createSessionToken();
  const now = new Date();
  const timeout = Number(siteConfig.security?.sessionTimeout || 43200) * 1000;
  const sessionRecord = {
    userId: user.id,
    username: user.username,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + timeout).toISOString()
  };

  await runSerialized(authStoreLockKey, async () => {
    const sessions = await readJson(sessionsPath, { sessions: {} });
    sessions.sessions[sessionToken] = sessionRecord;
    await writeJson(sessionsPath, sessions);
  });

  return {
    token: sessionToken,
    maxAge: Math.floor(timeout / 1000)
  };
}

export async function getSessionUser(sessionToken) {
  if (!sessionToken) {
    return null;
  }

  const [sessions, users] = await Promise.all([
    readJson(sessionsPath, { sessions: {} }),
    readJson(usersPath, { users: [] })
  ]);
  const session = sessions.sessions[sessionToken];

  if (!session) {
    return null;
  }

  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    await runSerialized(authStoreLockKey, async () => {
      const currentSessions = await readJson(sessionsPath, { sessions: {} });
      delete currentSessions.sessions[sessionToken];
      await writeJson(sessionsPath, currentSessions);
    });
    return null;
  }

  return users.users.find((user) => user.id === session.userId) || null;
}

export async function destroySession(sessionToken) {
  if (!sessionToken) {
    return;
  }

  await runSerialized(authStoreLockKey, async () => {
    const sessions = await readJson(sessionsPath, { sessions: {} });

    if (sessions.sessions[sessionToken]) {
      delete sessions.sessions[sessionToken];
      await writeJson(sessionsPath, sessions);
    }
  });
}

export async function listUsers() {
  const users = await readJson(usersPath, { users: [] });
  return users.users.sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
}

export async function createUser({ username, password, email = '', role = 'admin' }) {
  const normalizedUsername = (username || '').trim();
  const normalizedPassword = String(password || '');
  const normalizedEmail = (email || '').trim();
  if (!normalizedUsername || normalizedPassword.length < 8) {
    throw new Error('Username is required and password must be at least 8 characters');
  }

  const passwordSalt = createPasswordSalt();
  const passwordIterations = 120000;
  const user = {
    id: createUserId(normalizedUsername),
    username: normalizedUsername,
    passwordHash: hashPassword(normalizedPassword, passwordSalt, passwordIterations),
    passwordSalt,
    passwordIterations,
    email: normalizedEmail,
    role,
    createdAt: new Date().toISOString(),
    lastLogin: null
  };

  await runSerialized(authStoreLockKey, async () => {
    const userStore = await readJson(usersPath, { users: [] });

    if (userStore.users.some((item) => item.username === normalizedUsername)) {
      throw new Error('Username already exists');
    }

    userStore.users.push(user);
    await writeJson(usersPath, userStore);
  });

  return user;
}

export async function updateUser(userId, updates = {}, { actingUserId } = {}) {
  const normalizedEmail = typeof updates.email === 'string' ? updates.email.trim() : undefined;
  const normalizedRole = typeof updates.role === 'string' && updates.role.trim() ? updates.role.trim() : undefined;
  const normalizedPassword = updates.password == null ? '' : String(updates.password);

  if (normalizedRole && normalizedRole !== 'admin') {
    throw new Error('Unsupported role');
  }

  if (normalizedPassword && normalizedPassword.length < 8) {
    throw new Error('Password must be at least 8 characters');
  }

  return runSerialized(authStoreLockKey, async () => {
    const userStore = await readJson(usersPath, { users: [] });
    const user = userStore.users.find((item) => item.id === userId);

    if (!user) {
      throw new Error('User not found');
    }

    if (normalizedRole && user.role !== normalizedRole) {
      const adminCount = userStore.users.filter((item) => item.role === 'admin').length;

      if (user.role === 'admin' && adminCount <= 1) {
        throw new Error('At least one admin account must remain');
      }

      if (actingUserId && actingUserId === userId) {
        throw new Error('You cannot change the current user role');
      }

      user.role = normalizedRole;
    }

    if (normalizedEmail !== undefined) {
      user.email = normalizedEmail;
    }

    if (normalizedPassword) {
      const passwordSalt = createPasswordSalt();
      const passwordIterations = 120000;
      user.passwordSalt = passwordSalt;
      user.passwordIterations = passwordIterations;
      user.passwordHash = hashPassword(normalizedPassword, passwordSalt, passwordIterations);
    }

    await writeJson(usersPath, userStore);
    return user;
  });
}

export async function updateUserPassword(userId, currentPassword, nextPassword) {
  const normalizedCurrentPassword = String(currentPassword || '');
  const normalizedNextPassword = String(nextPassword || '');
  if (normalizedNextPassword.length < 8) {
    throw new Error('New password must be at least 8 characters');
  }
  return runSerialized(authStoreLockKey, async () => {
    const userStore = await readJson(usersPath, { users: [] });
    const user = userStore.users.find((item) => item.id === userId);

    if (!user) {
      throw new Error('User not found');
    }

    const computed = hashPassword(normalizedCurrentPassword, user.passwordSalt, user.passwordIterations);

    if (!timingSafeEqual(computed, user.passwordHash)) {
      throw new Error('Current password is incorrect');
    }

    const passwordSalt = createPasswordSalt();
    const passwordIterations = 120000;
    user.passwordSalt = passwordSalt;
    user.passwordIterations = passwordIterations;
    user.passwordHash = hashPassword(normalizedNextPassword, passwordSalt, passwordIterations);

    await writeJson(usersPath, userStore);
    return user;
  });
}

export async function deleteUser(userId, { actingUserId } = {}) {
  await runSerialized(authStoreLockKey, async () => {
    const userStore = await readJson(usersPath, { users: [] });
    const target = userStore.users.find((item) => item.id === userId);

    if (!target) {
      throw new Error('User not found');
    }

    if (actingUserId && actingUserId === userId) {
      throw new Error('You cannot delete the current user');
    }

    const adminCount = userStore.users.filter((item) => item.role === 'admin').length;

    if (target.role === 'admin' && adminCount <= 1) {
      throw new Error('At least one admin account must remain');
    }

    userStore.users = userStore.users.filter((item) => item.id !== userId);
    await writeJson(usersPath, userStore);

    const sessions = await readJson(sessionsPath, { sessions: {} });
    sessions.sessions = Object.fromEntries(
      Object.entries(sessions.sessions).filter(([, session]) => session.userId !== userId)
    );
    await writeJson(sessionsPath, sessions);
  });
}

async function touchUserLastLogin(userId) {
  await runSerialized(authStoreLockKey, async () => {
    const currentStore = await readJson(usersPath, { users: [] });
    const user = currentStore.users.find((item) => item.id === userId);

    if (!user) {
      return;
    }

    user.lastLogin = new Date().toISOString();
    await writeJson(usersPath, currentStore);
  });
}

function createAttemptKey(username = '', ipAddress = '') {
  return `${String(ipAddress || 'unknown').trim()}::${String(username || 'anonymous').trim().toLowerCase()}`;
}

function getLoginAttemptState(key) {
  const current = loginAttempts.get(key);

  if (!current) {
    return { failures: 0, firstFailureAt: 0, lockedUntil: 0 };
  }

  const now = Date.now();

  if (current.lockedUntil && current.lockedUntil > now) {
    return current;
  }

  if (!current.firstFailureAt || now - current.firstFailureAt > loginAttemptWindowMs) {
    loginAttempts.delete(key);
    return { failures: 0, firstFailureAt: 0, lockedUntil: 0 };
  }

  return current;
}

async function readJson(filePath, fallback) {
  return readJsonFile(filePath, fallback);
}

async function writeJson(filePath, payload) {
  await writeJsonAtomic(filePath, payload);
}
