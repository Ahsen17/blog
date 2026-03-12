import path from 'node:path';

export function sendHtml(res, statusCode, html, headers = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    ...headers
  });
  res.end(html);
}

export function sendJson(res, statusCode, payload, headers = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...headers
  });
  res.end(JSON.stringify(payload, null, 2));
}

export function sendXml(res, statusCode, xml, headers = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/xml; charset=utf-8',
    ...headers
  });
  res.end(xml);
}

export function redirect(res, location, statusCode = 302, headers = {}) {
  res.writeHead(statusCode, {
    Location: location,
    ...headers
  });
  res.end();
}

export function contentTypeForFile(filePath) {
  const extension = path.extname(filePath);
  const types = {
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.gif': 'image/gif',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp'
  };

  return types[extension] || 'application/octet-stream';
}

export async function readRequestBody(req) {
  const buffer = await readRequestBuffer(req);
  return buffer.toString('utf8');
}

export async function readRequestBuffer(req, { maxBytes = Infinity } = {}) {
  const chunks = [];
  let total = 0;

  for await (const chunk of req) {
    total += chunk.length;

    if (total > maxBytes) {
      const error = new Error('Request entity too large');
      error.code = 'REQUEST_TOO_LARGE';
      throw error;
    }

    chunks.push(chunk);
  }

  return Buffer.concat(chunks);
}

export async function readFormBody(req) {
  const raw = await readRequestBody(req);
  const params = new URLSearchParams(raw);
  return Object.fromEntries(params.entries());
}

export async function readJsonBody(req) {
  const raw = await readRequestBody(req);

  if (!raw.trim()) {
    return {};
  }

  return JSON.parse(raw);
}

export async function readMultipartForm(req, { maxBytes = Infinity } = {}) {
  const contentType = req.headers['content-type'] || '';
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);

  if (!boundaryMatch) {
    const error = new Error('Missing multipart boundary');
    error.code = 'INVALID_MULTIPART';
    throw error;
  }

  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const buffer = await readRequestBuffer(req, { maxBytes });
  const payload = buffer.toString('latin1');
  const marker = `--${boundary}`;
  const sections = payload.split(marker).slice(1, -1);
  const fields = {};
  const files = [];

  for (const section of sections) {
    const normalized = section.startsWith('\r\n') ? section.slice(2) : section;
    const separatorIndex = normalized.indexOf('\r\n\r\n');

    if (separatorIndex === -1) {
      continue;
    }

    const headerBlock = normalized.slice(0, separatorIndex);
    let bodyBlock = normalized.slice(separatorIndex + 4);

    if (bodyBlock.endsWith('\r\n')) {
      bodyBlock = bodyBlock.slice(0, -2);
    }

    const headers = Object.fromEntries(
      headerBlock
        .split('\r\n')
        .map((line) => line.split(/:\s*/, 2))
        .filter(([key, value]) => key && value)
        .map(([key, value]) => [key.toLowerCase(), value])
    );
    const disposition = headers['content-disposition'] || '';
    const nameMatch = disposition.match(/name="([^"]+)"/i);

    if (!nameMatch) {
      continue;
    }

    const fieldName = nameMatch[1];
    const fileNameMatch = disposition.match(/filename="([^"]*)"/i);

    if (!fileNameMatch || fileNameMatch[1] === '') {
      fields[fieldName] = Buffer.from(bodyBlock, 'latin1').toString('utf8');
      continue;
    }

    files.push({
      fieldName,
      filename: fileNameMatch[1],
      contentType: headers['content-type'] || 'application/octet-stream',
      buffer: Buffer.from(bodyBlock, 'latin1'),
      size: Buffer.byteLength(bodyBlock, 'latin1')
    });
  }

  return { fields, files };
}
