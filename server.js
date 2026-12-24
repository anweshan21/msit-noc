'use strict';
/**
 * MSIT Digital NOC Portal - zero-dependency Node.js server.
 * Serves the PWA frontend + JSON API + generated NOC PDFs.
 *
 *   node server.js          (uses PORT env var, default 3000)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./lib/store');
const { buildNocPDF } = require('./lib/pdf');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUB = path.join(__dirname, 'public');
const MAX_BODY = 1_000_000; // 1 MB JSON bodies (signature images fit comfortably)
const SESSION_TTL = 7 * 24 * 3600 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
};

/* ---------------- small utilities ---------------- */

const sessions = new Map(); // token -> { uid, exp }

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(new HttpError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > -1) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function safeUser(u) {
  const { salt, hash, ...rest } = u;
  return rest;
}

function auth(req) {
  const token = parseCookies(req).sid;
  if (!token) return null;
  const s = sessions.get(token);
  if (!s) return null;
  if (s.exp < Date.now()) {
    sessions.delete(token);
    return null;
  }
  const user = store.load().users.find((u) => u.id === s.uid);
  return user ? { user, token } : null;
}

function requireAuth(req, role) {
  const a = auth(req);
  if (!a) throw new HttpError(401, 'Please sign in to continue.');
  if (role && a.user.role !== role) throw new HttpError(403, 'You do not have permission for this action.');
  return a;
}

function startSession(res, user) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { uid: user.id, exp: Date.now() + SESSION_TTL });
  res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL / 1000}`);
}

function endSession(req, res) {
  const token = parseCookies(req).sid;
  if (token) sessions.delete(token);
  res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

function str(v, max = 500) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function isDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s));
}

/* ---------------- API ---------------- */

async function apiHandler(req, res, pathname, u) {
  const method = req.method;
  const seg = pathname.split('/').filter(Boolean); // ['api', ...]

  /* --- auth --- */

  if (method === 'POST' && pathname === '/api/auth/register') {
    const b = await readBody(req);
    const name = str(b.name, 80);
    const roll = str(b.roll, 30);
    const email = str(b.email, 120).toLowerCase();
    const dept = str(b.dept, 80);
    const year = str(b.year, 40);
    const phone = str(b.phone, 20);
    const password = typeof b.password === 'string' ? b.password : '';

    if (!name || !roll || !dept || !year || !password) {
      throw new HttpError(400, 'Name, roll number, department, year and password are required.');
    }
    if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters.');
    if (!store.DEPARTMENTS.includes(dept)) throw new HttpError(400, 'Please choose a valid department.');
    if (!store.YEARS.includes(year)) throw new HttpError(400, 'Please choose a valid year.');

    const db = store.load();
    const rollL = roll.toLowerCase();
    if (db.users.some((x) => x.roll && x.roll.toLowerCase() === rollL)) {
      throw new HttpError(409, 'An account with this roll number already exists.');
    }
    if (email && db.users.some((x) => (x.email || '').toLowerCase() === email)) {
      throw new HttpError(409, 'An account with this email already exists.');
    }

    const user = {
      id: store.nextUserId(),
      role: 'student',
      roll,
      name,
      dept,
      year,
      email,
      phone,
      ...store.hashPassword(password),
      createdAt: new Date().toISOString()
    };
    db.users.push(user);
    store.save();
    startSession(res, user);
    return json(res, 201, { user: safeUser(user) });
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const b = await readBody(req);
    const id = str(b.username, 120).toLowerCase();
    const password = typeof b.password === 'string' ? b.password : '';
    if (!id || !password) throw new HttpError(400, 'Username and password are required.');

    const db = store.load();
    const user = db.users.find((x) =>
      (x.role === 'principal' && (x.username || '').toLowerCase() === id) ||
      (x.role === 'student' && ((x.roll || '').toLowerCase() === id || (x.email || '').toLowerCase() === id))
    );
    if (!user || !store.verifyPassword(password, user)) {
      throw new HttpError(401, 'Invalid username or password.');
    }
    startSession(res, user);
    return json(res, 200, { user: safeUser(user) });
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    endSession(req, res);
    return json(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/auth/profile') {
    const { user } = requireAuth(req, 'principal');
    const b = await readBody(req);
    const name = str(b.name, 80);
    if (!name) throw new HttpError(400, 'Display name is required.');
    user.name = name;
    store.save();
    return json(res, 200, { user: safeUser(user) });
  }

  if (method === 'GET' && pathname === '/api/me') {
    // Returns200 with {user:null} when signed out so the SPA boots without console errors.
    const a = auth(req);
    return json(res, 200, { user: a ? safeUser(a.user) : null });
  }

  if (method === 'GET' && pathname === '/api/meta') {
    return json(res, 200, {
      departments: store.DEPARTMENTS,
      years: store.YEARS,
      purposes: store.PURPOSES,
      college: store.COLLEGE
    });
  }

  if (method === 'GET' && pathname === '/api/health') {
    return json(res, 200, { ok: true, uptime: process.uptime() });
  }

  /* --- statistics --- */

  if (method === 'GET' && pathname === '/api/stats') {
    const { user } = requireAuth(req);
    const db = store.load();
    const mine = user.role === 'student' ? db.applications.filter((a) => a.studentId === user.id) : db.applications;
    const count = (s) => mine.filter((a) => a.status === s).length;
    return json(res, 200, {
      total: mine.length,
      pending: count('pending'),
      approved: count('approved'),
      rejected: count('rejected'),
      withdrawn: count('withdrawn')
    });
  }

  /* --- applications --- */

  if (method === 'POST' && pathname === '/api/noc') {
    const { user } = requireAuth(req, 'student');
    const b = await readBody(req);

    const purpose = str(b.purpose, 80);
    const organization = str(b.organization, 200);
    const validFrom = str(b.validFrom, 10);
    const validTo = str(b.validTo, 10);
    const remarks = str(b.remarks, 1000);
    const phone = str(b.phone, 20) || user.phone || '';

    if (!store.PURPOSES.includes(purpose)) throw new HttpError(400, 'Please choose a valid purpose.');
    if (!organization) throw new HttpError(400, 'Organization / place is required.');
    if (!isDate(validFrom) || !isDate(validTo)) throw new HttpError(400, 'Please provide valid from/to dates.');
    if (validTo < validFrom) throw new HttpError(400, 'The "valid to" date must be after the "valid from" date.');

    const db = store.load();
    const id = store.nextNocId();
    const year = new Date().getFullYear();
    const noc = {
      id,
      ref: `MSIT/NOC/${year}/${String(id).padStart(4, '0')}`,
      studentId: user.id,
      student: {
        name: user.name,
        roll: user.roll,
        dept: user.dept,
        year: user.year,
        email: user.email,
        phone
      },
      purpose,
      organization,
      validFrom,
      validTo,
      remarks,
      status: 'pending',
      submittedAt: new Date().toISOString(),
      decidedAt: null,
      decidedBy: null,
      decidedByName: null,
      decisionRemark: '',
      signature: null
    };
    db.applications.unshift(noc);
    store.save();
    return json(res, 201, { noc });
  }

  if (method === 'GET' && pathname === '/api/noc/mine') {
    const { user } = requireAuth(req, 'student');
    const db = store.load();
    const list = db.applications
      .filter((a) => a.studentId === user.id)
      .sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : -1));
    return json(res, 200, { list });
  }

  if (method === 'GET' && pathname === '/api/noc/queue') {
    requireAuth(req, 'principal');
    const status = u.searchParams.get('status') || 'pending';
    const db = store.load();
    let list = db.applications;
    if (status !== 'all') list = list.filter((a) => a.status === status);
    list = list.slice().sort((a, b) => (status === 'pending' || status === 'all'
      ? (a.submittedAt < b.submittedAt ? -1 : 1)
      : (a.submittedAt < b.submittedAt ? 1 : -1)));
    return json(res, 200, { list });
  }

  // --- single application ---

  if (seg[1] === 'noc' && seg[2] && !seg[3] && method === 'GET') {
    const { user } = requireAuth(req);
    const id = Number(seg[2]);
    const db = store.load();
    const noc = db.applications.find((a) => a.id === id);
    if (!noc) throw new HttpError(404, 'Application not found.');
    if (user.role === 'student' && noc.studentId !== user.id) throw new HttpError(403, 'Not your application.');
    return json(res, 200, { noc });
  }

  if (seg[1] === 'noc' && seg[2] && seg[3] === 'decision' && method === 'POST') {
    const { user } = requireAuth(req, 'principal');
    const id = Number(seg[2]);
    const b = await readBody(req);
    const db = store.load();
    const noc = db.applications.find((a) => a.id === id);
    if (!noc) throw new HttpError(404, 'Application not found.');
    if (noc.status !== 'pending') throw new HttpError(409, 'This application has already been processed.');

    if (b.action === 'approve') {
      const sig = b.signature;
      if (!sig || typeof sig.data !== 'string' || !sig.data.startsWith('data:image/jpeg;base64,')) {
        throw new HttpError(400, 'A drawn signature is required to approve the NOC.');
      }
      const b64 = sig.data.slice(sig.data.indexOf(',') + 1);
      let jpeg;
      try {
        jpeg = Buffer.from(b64, 'base64');
      } catch (e) {
        throw new HttpError(400, 'Signature image is corrupt.');
      }
      if (jpeg.length < 128 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
        throw new HttpError(400, 'Signature must be a JPEG image.');
      }
      if (jpeg.length > 700_000) throw new HttpError(400, 'Signature image is too large.');

      noc.status = 'approved';
      noc.signature = {
        data: sig.data,
        width: Math.min(4000, Math.max(1, Number(sig.width) || 800)),
        height: Math.min(4000, Math.max(1, Number(sig.height) || 300))
      };
      noc.decidedAt = new Date().toISOString();
      noc.decidedBy = user.id;
      noc.decidedByName = user.name;
      noc.decisionRemark = str(b.remark, 500);
      store.save();
      return json(res, 200, { noc });
    }

    if (b.action === 'reject') {
      const remark = str(b.remark, 500);
      if (!remark) throw new HttpError(400, 'A remark is required when rejecting an application.');
      noc.status = 'rejected';
      noc.decidedAt = new Date().toISOString();
      noc.decidedBy = user.id;
      noc.decidedByName = user.name;
      noc.decisionRemark = remark;
      noc.signature = null;
      store.save();
      return json(res, 200, { noc });
    }

    throw new HttpError(400, 'Unknown action.');
  }

  if (seg[1] === 'noc' && seg[2] && seg[3] === 'withdraw' && method === 'POST') {
    const { user } = requireAuth(req, 'student');
    const id = Number(seg[2]);
    const db = store.load();
    const noc = db.applications.find((a) => a.id === id);
    if (!noc) throw new HttpError(404, 'Application not found.');
    if (noc.studentId !== user.id) throw new HttpError(403, 'Not your application.');
    if (noc.status !== 'pending') throw new HttpError(409, 'Only pending applications can be withdrawn.');
    noc.status = 'withdrawn';
    noc.decidedAt = new Date().toISOString();
    store.save();
    return json(res, 200, { noc });
  }

  if (seg[1] === 'noc' && seg[2] && seg[3] === 'pdf' && method === 'GET') {
    const { user } = requireAuth(req);
    const id = Number(seg[2]);
    const db = store.load();
    const noc = db.applications.find((a) => a.id === id);
    if (!noc) throw new HttpError(404, 'Application not found.');
    if (user.role === 'student' && noc.studentId !== user.id) throw new HttpError(403, 'Not your application.');
    if (noc.status !== 'approved') throw new HttpError(409, 'The NOC PDF is available only after the Principal signs it.');

    const principal = db.users.find((x) => x.role === 'principal');
    const principalName = noc.decidedByName || (principal ? principal.name : 'Principal');
    const buf = buildNocPDF(noc, { principalName });
    const filename = `NOC_${String(noc.student.roll || 'MSIT').replace(/[^\w-]+/g, '')}_${noc.ref.replace(/[^\w]+/g, '-')}.pdf`;
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buf.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(buf);
    return undefined;
  }

  throw new HttpError(404, 'API endpoint not found.');
}

/* ---------------- static files ---------------- */

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return json(res, 405, { error: 'Method not allowed' });
  }
  let rel = pathname === '/' ? '/index.html' : pathname;
  let full = path.normalize(path.join(PUB, rel));
  if (!full.startsWith(PUB)) {
    return json(res, 403, { error: 'Forbidden' });
  }
  if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
    full = path.join(full, 'index.html');
  }
  if (!fs.existsSync(full)) {
    // SPA fallback (hash routing also covers this)
    full = path.join(PUB, 'index.html');
  }
  const ext = path.extname(full).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const stat = fs.statSync(full);
  const cache = ext === '.html' ? 'no-cache' : 'public, max-age=300';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff'
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(full).pipe(res);
  return undefined;
}

/* ---------------- server ---------------- */

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch (e) {
    return json(res, 400, { error: 'Bad request' });
  }
  const pathname = decodeURIComponent(url.pathname);
  try {
    if (pathname === '/api/health' || pathname.startsWith('/api/')) {
      await apiHandler(req, res, pathname, url);
    } else {
      serveStatic(req, res, pathname);
    }
    console.log(`${new Date().toISOString()} ${req.method} ${pathname} -> ${res.statusCode}`);
  } catch (err) {
    if (err instanceof HttpError) {
      if (!res.headersSent) json(res, err.status, { error: err.message });
    } else {
      console.error(`${new Date().toISOString()} ERROR ${req.method} ${pathname}`, err);
      if (!res.headersSent) json(res, 500, { error: 'Internal server error' });
    }
  }
});

server.listen(PORT, HOST, () => {
  store.load(); // initialise / seed the database
  console.log('');
  console.log('  ┌───────────────────────────────────────────────────────────┐');
  console.log('  │  MSIT Digital NOC Portal                                 │');
  console.log('  │  Meghnad Saha Institute of Technology                    │');
  console.log('  └───────────────────────────────────────────────────────────┘');
  console.log(`  Local:    http://localhost:${PORT}`);
  console.log(`  Network:  http://0.0.0.0:${PORT}`);
  console.log(`  Database: ${store.DB_FILE}`);
  console.log('');
  console.log('  Demo logins');
  console.log('    Principal : principal / msit@2026');
  console.log('    Student   : 21CS001   / student@123');
  console.log('');
});
