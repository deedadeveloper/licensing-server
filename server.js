const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const HOST = process.env.HOST || '127.0.0.1';
const LOOPBACK = ['127.0.0.1', 'localhost', '::1'];
if (!LOOPBACK.includes(HOST) && process.env.ALLOW_REMOTE !== '1') {
  console.error(`Refusing non-loopback HOST=${HOST}. Set ALLOW_REMOTE=1 only behind a TLS proxy.`);
  process.exit(1);
}
const PORT = Number(process.env.PORT || 3000);
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'licensing.sqlite');
const MAX_BODY = 16 * 1024;

const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS licenses (
    key TEXT PRIMARY KEY,
    client_name TEXT,
    status TEXT DEFAULT 'active',
    expires_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

function isAdmin(req) {
  if (!ADMIN_TOKEN) return false;
  const given = req.headers['x-admin-token'] || '';
  const a = Buffer.from(String(given));
  const b = Buffer.from(ADMIN_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function requireAdmin(req, res) {
  if (!ADMIN_TOKEN) {
    sendJson(res, 503, { error: 'ADMIN_TOKEN is not set on the server' });
    return false;
  }
  if (!isAdmin(req)) {
    sendJson(res, 401, { error: 'Admin token required' });
    return false;
  }
  return true;
}

function readJsonBody(req, res, done) {
  let body = '';
  let tooBig = false;
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > MAX_BODY) tooBig = true;
  });
  req.on('end', () => {
    if (tooBig) return sendJson(res, 413, { error: 'Body too large' });
    try {
      done(JSON.parse(body || '{}'));
    } catch {
      sendJson(res, 400, { error: 'Invalid JSON body' });
    }
  });
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    return sendJson(res, 400, { error: 'Bad URL' });
  }

  if (url.pathname === '/' && req.method === 'GET') {
    const htmlPath = path.join(__dirname, 'public', 'index.html');
    fs.readFile(htmlPath, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        return res.end('Error loading dashboard');
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(data);
    });
  } else if (url.pathname === '/health' && req.method === 'GET') {
    sendJson(res, 200, { status: 'healthy', database: 'native-sqlite' });
  } else if (url.pathname === '/api/licenses' && req.method === 'GET') {
    if (!requireAdmin(req, res)) return;
    const licenses = db.prepare('SELECT * FROM licenses ORDER BY created_at DESC').all();
    sendJson(res, 200, licenses);
  } else if ((url.pathname === '/licenses' || url.pathname === '/api/licenses') && req.method === 'POST') {
    if (!requireAdmin(req, res)) return;
    readJsonBody(req, res, ({ client_name, duration_days }) => {
      const name = typeof client_name === 'string' ? client_name.trim() : '';
      if (!name || name.length > 200) {
        return sendJson(res, 400, { error: 'client_name is required (max 200 chars)' });
      }
      let expires_at = null;
      if (duration_days !== undefined && duration_days !== null && duration_days !== '') {
        const days = Number(duration_days);
        if (!Number.isInteger(days) || days < 1 || days > 3650) {
          return sendJson(res, 400, { error: 'duration_days must be a whole number 1-3650' });
        }
        const expDate = new Date();
        expDate.setDate(expDate.getDate() + days);
        expires_at = expDate.toISOString().slice(0, 19).replace('T', ' ');
      }
      const key = crypto.randomUUID();
      db.prepare('INSERT INTO licenses (key, client_name, status, expires_at) VALUES (?, ?, ?, ?)')
        .run(key, name, 'active', expires_at);
      sendJson(res, 201, { key, client_name: name, status: 'active', expires_at });
    });
  } else if (url.pathname.startsWith('/verify/') && req.method === 'GET') {
    const key = decodeURIComponent(url.pathname.slice('/verify/'.length));
    if (!key) return sendJson(res, 400, { valid: false, error: 'License key required' });
    const license = db.prepare('SELECT status, expires_at FROM licenses WHERE key = ?').get(key);
    if (!license) return sendJson(res, 404, { valid: false, error: 'License not found' });
    if (license.status !== 'active') {
      return sendJson(res, 200, { valid: false, error: `License is ${license.status}` });
    }
    if (license.expires_at && new Date() > new Date(license.expires_at + 'Z')) {
      return sendJson(res, 200, { valid: false, error: 'License has expired' });
    }
    sendJson(res, 200, { valid: true, expires_at: license.expires_at });
  } else if (url.pathname.startsWith('/revoke/') && req.method === 'POST') {
    if (!requireAdmin(req, res)) return;
    const key = decodeURIComponent(url.pathname.slice('/revoke/'.length));
    if (!key) return sendJson(res, 400, { error: 'License key required' });
    const result = db.prepare('UPDATE licenses SET status = ? WHERE key = ?').run('revoked', key);
    if (result.changes > 0) {
      sendJson(res, 200, { success: true, message: `License ${key} has been revoked` });
    } else {
      sendJson(res, 404, { success: false, error: 'License not found' });
    }
  } else {
    sendJson(res, 404, { error: 'Not Found' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Licensing server running on http://${HOST}:${PORT}`);
  if (!ADMIN_TOKEN) console.log('WARNING: ADMIN_TOKEN not set, admin endpoints disabled');
});
