import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const queues = new Map();

export async function runSerialized(key, task) {
  const previous = queues.get(key) || Promise.resolve();
  const running = previous.catch(() => {}).then(task);
  queues.set(
    key,
    running.finally(() => {
      if (queues.get(key) === running) {
        queues.delete(key);
      }
    })
  );
  return running;
}

export async function readJsonFile(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function writeJsonAtomic(filePath, payload) {
  await writeFileAtomic(filePath, JSON.stringify(payload, null, 2));
}

export async function writeFileAtomic(filePath, content) {
  const directory = path.dirname(filePath);
  const tempPath = path.join(directory, `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);

  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(tempPath, content, 'utf8');
  await fs.rename(tempPath, filePath);
}
