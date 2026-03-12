import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSerialized, writeFileAtomic } from '../utils/fileStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const dataDir = path.join(rootDir, 'data');
const backupDir = path.join(dataDir, 'backups');
const includedDirectories = ['config', 'posts', 'users', 'uploads', 'logs'];
const backupLockKey = 'backup-store';
const backupRetention = 7;
const backupSchemaVersion = 1;
let backupSchedulerStarted = false;

export async function listBackups() {
  try {
    const files = (await fs.readdir(backupDir))
      .filter((file) => file.endsWith('.json'))
      .sort()
      .reverse();
    const backups = [];

    for (const file of files) {
      try {
        const snapshot = JSON.parse(await fs.readFile(path.join(backupDir, file), 'utf8'));
        backups.push({
          id: snapshot.id,
          createdAt: snapshot.createdAt,
          reason: snapshot.reason || 'manual',
          fileCount: snapshot.files?.length || 0,
          size: Buffer.byteLength(JSON.stringify(snapshot), 'utf8')
        });
      } catch {
        continue;
      }
    }

    return backups;
  } catch {
    return [];
  }
}

export async function createBackupSnapshot({ reason = 'manual' } = {}) {
  return runSerialized(backupLockKey, async () => {
    return writeSnapshot({ reason });
  });
}

export async function exportBackupSnapshot(snapshotId = '') {
  const snapshot = snapshotId ? await readBackupSnapshot(snapshotId) : await createAndReadExportSnapshot();
  return {
    fileName: `canvas-log-backup-${snapshot.id}.json`,
    body: JSON.stringify(snapshot, null, 2)
  };
}

export async function restoreBackupSnapshot(snapshotId) {
  if (!snapshotId) {
    throw new Error('备份快照不存在');
  }

  return runSerialized(backupLockKey, async () => {
    const snapshot = await readBackupSnapshot(snapshotId);
    await writeSnapshot({ reason: `pre-restore:${snapshotId}` });
    await clearRestorableDirectories();

    for (const file of snapshot.files || []) {
      const outputPath = path.join(dataDir, file.path);

      if (!outputPath.startsWith(dataDir)) {
        throw new Error('备份文件路径非法');
      }

      await fs.mkdir(path.dirname(outputPath), { recursive: true });
      await fs.writeFile(outputPath, Buffer.from(file.content, 'base64'));
    }

    return {
      id: snapshot.id,
      restoredAt: new Date().toISOString(),
      fileCount: snapshot.files?.length || 0
    };
  });
}

export async function ensureDailyBackup() {
  const backups = await listBackups();
  const today = new Date().toISOString().slice(0, 10);

  if (backups.some((item) => item.createdAt && item.createdAt.startsWith(today) && item.reason === 'scheduled')) {
    return null;
  }

  return createBackupSnapshot({ reason: 'scheduled' });
}

export function startBackupScheduler() {
  if (backupSchedulerStarted) {
    return;
  }

  backupSchedulerStarted = true;
  ensureDailyBackup().catch((error) => {
    console.error('Failed to create daily backup', error);
  });

  setInterval(() => {
    ensureDailyBackup().catch((error) => {
      console.error('Failed to create daily backup', error);
    });
  }, 60 * 60 * 1000).unref();
}

async function createAndReadExportSnapshot() {
  const created = await createBackupSnapshot({ reason: 'export' });
  return readBackupSnapshot(created.id);
}

async function writeSnapshot({ reason }) {
  const snapshot = {
    id: createBackupId(),
    createdAt: new Date().toISOString(),
    reason,
    schemaVersion: backupSchemaVersion,
    files: await collectBackupFiles()
  };
  const outputPath = path.join(backupDir, `${snapshot.id}.json`);

  await writeFileAtomic(outputPath, JSON.stringify(snapshot, null, 2));
  await pruneOldBackups();

  return {
    id: snapshot.id,
    createdAt: snapshot.createdAt,
    reason: snapshot.reason,
    fileCount: snapshot.files.length,
    path: outputPath
  };
}

async function readBackupSnapshot(snapshotId) {
  const snapshotPath = path.join(backupDir, `${snapshotId}.json`);

  try {
    const snapshot = JSON.parse(await fs.readFile(snapshotPath, 'utf8'));

    if (!Array.isArray(snapshot.files)) {
      throw new Error('invalid');
    }

    return snapshot;
  } catch {
    throw new Error('备份快照不存在');
  }
}

async function collectBackupFiles() {
  const files = [];

  for (const directory of includedDirectories) {
    const fullPath = path.join(dataDir, directory);
    await walkDirectory(fullPath, directory, files);
  }

  return files;
}

async function walkDirectory(fullPath, relativeRoot, files) {
  let entries = [];

  try {
    entries = await fs.readdir(fullPath, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const absolutePath = path.join(fullPath, entry.name);
    const relativePath = path.join(relativeRoot, entry.name);

    if (entry.isDirectory()) {
      await walkDirectory(absolutePath, relativePath, files);
      continue;
    }

    if (!entry.isFile()) {
      continue;
    }

    const content = await fs.readFile(absolutePath);
    files.push({
      path: relativePath.replaceAll(path.sep, '/'),
      size: content.length,
      content: content.toString('base64')
    });
  }
}

async function clearRestorableDirectories() {
  for (const directory of includedDirectories) {
    await fs.rm(path.join(dataDir, directory), { recursive: true, force: true });
  }
}

async function pruneOldBackups() {
  try {
    const files = (await fs.readdir(backupDir))
      .filter((file) => file.endsWith('.json'))
      .sort()
      .reverse();

    for (const file of files.slice(backupRetention)) {
      await fs.unlink(path.join(backupDir, file));
    }
  } catch {
    return;
  }
}

function createBackupId() {
  return new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
}
