import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const configPath = path.join(rootDir, 'data', 'config', 'site.json');
const uploadsDir = path.join(rootDir, 'data', 'uploads', 'images');

export async function saveUploadedImage(file) {
  const config = await readJson(configPath, {});
  const maxFileSize = Number(config.upload?.maxFileSize || 5 * 1024 * 1024);
  const allowedTypes = new Set(config.upload?.allowedTypes || []);

  if (!file || !file.buffer || !file.buffer.length) {
    throw createUploadError('请选择要上传的图片文件。', 400);
  }

  if (file.size > maxFileSize) {
    throw createUploadError('上传文件超过大小限制。', 413);
  }

  const detected = detectImageType(file.buffer);

  if (!detected || !allowedTypes.has(detected.mimeType)) {
    throw createUploadError('仅支持上传安全的图片格式。', 400);
  }

  const extension = detected.extension;
  const outputName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${extension}`;
  const outputPath = path.join(uploadsDir, outputName);

  await fs.mkdir(uploadsDir, { recursive: true });
  await fs.writeFile(outputPath, file.buffer);

  return {
    filename: outputName,
    mimeType: detected.mimeType,
    size: file.size,
    url: `/uploads/images/${outputName}`
  };
}

function detectImageType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }

  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', extension: 'png' };
  }

  if (buffer.length >= 6) {
    const header = buffer.subarray(0, 6).toString('ascii');

    if (header === 'GIF87a' || header === 'GIF89a') {
      return { mimeType: 'image/gif', extension: 'gif' };
    }
  }

  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }

  return null;
}

function createUploadError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

async function readJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
