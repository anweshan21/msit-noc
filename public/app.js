/* ============================================================
   MSIT Digital NOC Portal - frontend (vanilla JS SPA)
   ============================================================ */
'use strict';

/* ---------------- helpers ---------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function api(path, opts = {}) {
  const init = {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin'
  };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
  const res = await fetch(path, init);
  let data = null;
  try { data = await res.json(); } catch (e) { /* non-JSON */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

let toastTimer = null;
function toast(msg, kind = 'ok') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast ' + kind;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtDT(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const CHIP = {
  pending: ['Pending', 'chip-pending'],
  approved: ['Approved', 'chip-approved'],
  rejected: ['Rejected', 'chip-rejected'],
  withdrawn: ['Withdrawn', 'chip-withdrawn']
};
function chip(status) {
  const [t, c] = CHIP[status] || [status, 'chip-withdrawn'];
  return `<span class="chip ${c}">${t}</span>`;
}

function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

/** Friendly greeting name: first name for students, full name for the Principal. */
function friendlyName(u) {
  if (u.role === 'principal') return u.name;
  return u.name.split(/\s+/)[0] || u.name;
}

/* ---------------- motion helpers ---------------- */

const prefersReduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Count-up animation for dashboard stat numbers. */
function animateCounters(root) {
  if (prefersReduced()) return;
  $$('.stat strong', root || document).forEach((el) => {
    const target = Number(el.textContent);
    if (!target || isNaN(target)) return;
    const t0 = performance.now();
    const dur = 750;
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      el.textContent = String(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    };
    el.textContent = '0';
    requestAnimationFrame(tick);
  });
}

/** Fade sections/cards in as they scroll into view (landing page). */
function setupReveal() {
  const els = $$('[data-reveal]');
  if (!('IntersectionObserver' in window) || prefersReduced()) {
    els.forEach((el) => el.classList.add('in'));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) {
        e.target.classList.add('in');
        io.unobserve(e.target);
      }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  els.forEach((el) => io.observe(el));
}

/* ---------------- state ---------------- */

let ME = null;
let META = null;

/* ---------------- navigation ---------------- */

function renderNav() {
  const el = $('#navAuth');
  if (!ME) {
    el.innerHTML = '<a class="btn btn-sm btn-primary" href="#/login">Sign in</a>';
    return;
  }
  const initials = ME.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const home = ME.role === 'principal' ? '#/principal' : '#/dashboard';
  el.innerHTML = `
    <a class="user-chip" href="${home}" title="Go to dashboard">
      <span class="avatar">${esc(initials)}</span>
      <span class="u-meta"><strong>${esc(ME.name)}</strong><small>${ME.role === 'principal' ? 'Principal' : 'Student'}</small></span>
    </a>
    <button class="btn btn-sm btn-ghost" id="logoutBtn" type="button">Sign out</button>`;
  $('#logoutBtn').addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch (e) { /* ignore */ }
    ME = null;
    location.hash = '#/';
    renderNav();
    toast('Signed out successfully.');
  });
}

/* ---------------- router ---------------- */

const view = () => $('#view');
const landing = () => $('#landing');

async function router() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const q = new URLSearchParams(qs || '');

  renderNav();

  // landing
  if (parts.length === 0) {
    view().hidden = true;
    landing().hidden = false;
    document.title = 'MSIT Digital NOC Portal · Meghnad Saha Institute of Technology';
    return;
  }

  landing().hidden = true;
  view().hidden = false;

  const needsAuth = ['dashboard', 'apply', 'noc', 'settings', 'principal'];
  if (needsAuth.includes(parts[0]) && !ME) {
    return renderLogin(new URLSearchParams({ next: raw }));
  }

  try {
    switch (parts[0]) {
      case 'login':
        return renderLogin(q);
      case 'register':
        return renderRegister();
      case 'dashboard':
        if (ME.role === 'principal') { location.hash = '#/principal'; return; }
        return renderDashboard();
      case 'apply':
        if (ME.role !== 'student') { location.hash = '#/principal'; return; }
        return renderApply();
      case 'noc':
        return renderNoc(Number(parts[1]));
      case 'principal':
        if (ME.role !== 'principal') { location.hash = '#/dashboard'; return; }
        return renderPrincipal(q.get('status') || 'pending');
      case 'settings':
        return renderSettings();
      default:
        view().innerHTML = `<div class="empty"><div class="big">🧭</div><h3>Page not found</h3>
          <p>The page you are looking for does not exist.</p>
          <p><a class="btn btn-primary" href="#/">Back to home</a></p></div>`;
    }
  } catch (err) {
    if (err.status === 401) {
      ME = null;
      renderNav();
      return renderLogin(new URLSearchParams({ next: raw }));
    }
    toast(err.message, 'err');
    view().innerHTML = `<div class="empty"><div class="big">⚠️</div><h3>Something went wrong</h3>
      <p>${esc(err.message)}</p><p><a class="btn btn-primary" href="#/">Back to home</a></p></div>`;
  }
}

function setView(html, wire) {
  view().innerHTML = html;
  window.scrollTo({ top: 0, behavior: 'auto' });
  animateCounters(view());
  if (wire) wire();
}

/* ---------------- login ---------------- */

function renderLogin(q) {
  const role = q.get('role') === 'principal' ? 'principal' : 'student';
  document.title = 'Sign in · MSIT NOC Portal';
  setView(`
    <div class="container auth-wrap">
      <div class="card auth-card">
        <div class="seg">
          <a href="#/login" class="${role === 'student' ? 'active' : ''}">Student</a>
          <a href="#/login?role=principal" class="${role === 'principal' ? 'active' : ''}">Principal</a>
        </div>
        <h1>${role === 'principal' ? "Principal's sign in" : 'Student sign in'}</h1>
        <p class="auth-sub">${role === 'principal'
          ? 'Review applications and issue signed NOCs.'
          : 'Apply for an NOC and download your signed copy.'}</p>
        <form id="loginForm">
          <div class="form-grid">
            <div class="field full">
              <label>${role === 'principal' ? 'Username' : 'Roll number or email'} <span class="req">*</span></label>
              <input name="username" autocomplete="username" required
                placeholder="${role === 'principal' ? 'principal' : '21CS001'}"
                value="${role === 'student' ? '' : 'principal'}">
            </div>
            <div class="field full">
              <label>Password <span class="req">*</span></label>
              <input name="password" type="password" autocomplete="current-password" required placeholder="••••••••">
            </div>
          </div>
          <div class="form-actions">
            <button class="btn btn-primary btn-block btn-lg" type="submit">Sign in</button>
          </div>
        </form>
        <div class="hint-box ${role === 'principal' ? 'red' : ''}">
          <strong>Demo credentials</strong><br>
          ${role === 'principal'
            ? 'Username <code>principal</code> · Password <code>msit@2026</code>'
            : 'Roll <code>21CS001</code> · Password <code>student@123</code>'}
        </div>
        ${role === 'student'
          ? `<p class="center muted" style="margin-top:1.1rem">New student? <a href="#/register"><strong>Create an account</strong></a></p>`
          : ''}
      </div>
    </div>`, () => {
    $('#loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const btn = e.target.querySelector('button[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Signing in…';
      try {
        const d = await api('/api/auth/login', {
          method: 'POST',
          body: { username: f.get('username'), password: f.get('password') }
        });
        ME = d.user;
        renderNav();
        const next = q.get('next');
        location.hash = '#' + (next || (ME.role === 'principal' ? '/principal' : '/dashboard'));
        toast(`Welcome back, ${friendlyName(ME)}!`);
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Sign in';
      }
    });
  });
}

/* ---------------- register ---------------- */

function renderRegister() {
  document.title = 'Student registration · MSIT NOC Portal';
  const deptOpts = (META ? META.departments : []).map((d) => `<option>${esc(d)}</option>`).join('');
  const yearOpts = (META ? META.years : []).map((y) => `<option>${esc(y)}</option>`).join('');
  setView(`
    <div class="container auth-wrap wide">
      <div class="card auth-card">
        <h1>Student registration</h1>
        <p class="auth-sub">Create your account with your college details.</p>
        <form id="regForm">
          <div class="form-grid">
            <div class="field full">
              <label>Full name <span class="req">*</span></label>
              <input name="name" required maxlength="80" placeholder="e.g. Ananya Sharma" autocomplete="name">
            </div>
            <div class="field">
              <label>Roll number <span class="req">*</span></label>
              <input name="roll" required maxlength="30" placeholder="e.g. 23CS042">
            </div>
            <div class="field">
              <label>College email</label>
              <input name="email" type="email" maxlength="120" placeholder="you@msit.edu.in" autocomplete="email">
            </div>
            <div class="field">
              <label>Department <span class="req">*</span></label>
              <select name="dept" required>${deptOpts}</select>
            </div>
            <div class="field">
              <label>Year <span class="req">*</span></label>
              <select name="year" required>${yearOpts}</select>
            </div>
            <div class="field">
              <label>Phone</label>
              <input name="phone" maxlength="20" placeholder="98xxxxxxxx" autocomplete="tel">
            </div>
            <div class="field">
              <label>Password <span class="req">*</span></label>
              <input name="password" type="password" required minlength="6" autocomplete="new-password" placeholder="Minimum 6 characters">
            </div>
          </div>
          <div class="form-actions">
            <button class="btn btn-primary btn-block btn-lg" type="submit">Create account</button>
          </div>
        </form>
        <p class="center muted" style="margin-top:1.1rem">Already registered? <a href="#/login"><strong>Sign in</strong></a></p>
      </div>
    </div>`, () => {
    $('#regForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const btn = e.target.querySelector('button[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Creating account…';
      try {
        const d = await api('/api/auth/register', {
          method: 'POST',
          body: {
            name: f.get('name'), roll: f.get('roll'), email: f.get('email'),
            dept: f.get('dept'), year: f.get('year'), phone: f.get('phone'),
            password: f.get('password')
          }
        });
        ME = d.user;
        renderNav();
        location.hash = '#/dashboard';
        toast('Account created — welcome to MSIT!');
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Create account';
      }
    });
  });
}

/* ---------------- student dashboard ---------------- */

async function renderDashboard() {
  document.title = 'My dashboard · MSIT NOC Portal';
  setView('<div class="container"><div class="loading">Loading your applications…</div></div>');
  const [stats, mine] = await Promise.all([api('/api/stats'), api('/api/noc/mine')]);
  const list = mine.list;

  const rows = list.map((n) => `
    <button class="list-row st-${n.status}" data-goto="#/noc/${n.id}" type="button">
      <span>
        <span class="ref">${esc(n.ref)}</span>
        <span class="sub">${esc(n.purpose)} · ${esc(n.organization)}</span>
      </span>
      <span class="col-hide"><span class="cell-label">Submitted</span><span class="cell-value">${fmtDate(n.submittedAt)}</span></span>
      <span class="col-hide"><span class="cell-label">Validity</span><span class="cell-value">${fmtDate(n.validFrom)} → ${fmtDate(n.validTo)}</span></span>
      ${chip(n.status)}
      <span class="muted">→</span>
    </button>`).join('');

  setView(`
    <div class="container">
      <div class="page-head">
        <div>
          <h1>Welcome, ${esc(friendlyName(ME))} 👋</h1>
          <p>${esc(ME.roll)} · ${esc(ME.dept)} · ${esc(ME.year)}</p>
        </div>
        <a class="btn btn-red btn-lg" href="#/apply">＋ Apply for NOC</a>
      </div>

      <div class="stat-grid">
        <div class="stat"><strong>${stats.total}</strong><span>Total applications</span></div>
        <div class="stat s-amber"><strong>${stats.pending}</strong><span>Pending</span></div>
        <div class="stat s-green"><strong>${stats.approved}</strong><span>Approved</span></div>
        <div class="stat s-red"><strong>${stats.rejected}</strong><span>Rejected</span></div>
      </div>

      <h2 style="font-size:1.25rem">My applications</h2>
      ${list.length
        ? `<div class="list">${rows}</div>`
        : `<div class="empty">
             <div class="big">📝</div>
             <h3>No applications yet</h3>
             <p>Apply for your first NOC — it reaches the Principal instantly.</p>
             <p><a class="btn btn-red" href="#/apply">Apply for NOC</a></p>
           </div>`}
    </div>`);
}

/* ---------------- apply form ---------------- */

function renderApply() {
  document.title = 'Apply for NOC · MSIT NOC Portal';
  const purposeOpts = META.purposes.map((p) => `<option>${esc(p)}</option>`).join('');
  setView(`
    <div class="container auth-wrap wide">
      <div class="page-head">
        <div>
          <h1>Apply for NOC</h1>
          <p>Fill the form below — your application goes to the Principal for signature.</p>
        </div>
      </div>
      <div class="card auth-card" style="text-align:left">
        <form id="nocForm">
          <div class="form-grid">
            <div class="field full">
              <label>Applicant</label>
              <input value="${esc(ME.name)} · ${esc(ME.roll)} · ${esc(ME.dept)}" disabled>
            </div>
            <div class="field">
              <label>Purpose of NOC <span class="req">*</span></label>
              <select name="purpose" required>${purposeOpts}</select>
            </div>
            <div class="field">
              <label>Organization / place <span class="req">*</span></label>
              <input name="organization" required maxlength="200"
                placeholder="e.g. University of XYZ / TCS Kolkata / Passport Office">
            </div>
            <div class="field">
              <label>Valid from <span class="req">*</span></label>
              <input name="validFrom" type="date" required value="${todayISO(1)}">
            </div>
            <div class="field">
              <label>Valid until <span class="req">*</span></label>
              <input name="validTo" type="date" required value="${todayISO(180)}">
            </div>
            <div class="field">
              <label>Contact number</label>
              <input name="phone" maxlength="20" placeholder="98xxxxxxxx" value="${esc(ME.phone || '')}">
            </div>
            <div class="field full">
              <label>Additional remarks</label>
              <textarea name="remarks" maxlength="1000"
                placeholder="Anything the Principal should know (optional)"></textarea>
            </div>
          </div>
          <div class="form-actions">
            <button class="btn btn-primary btn-lg" type="submit">Submit application</button>
            <a class="btn btn-ghost btn-lg" href="#/dashboard">Cancel</a>
          </div>
        </form>
      </div>
    </div>`, () => {
    $('#nocForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const btn = e.target.querySelector('button[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Submitting…';
      try {
        const d = await api('/api/noc', {
          method: 'POST',
          body: {
            purpose: f.get('purpose'), organization: f.get('organization'),
            validFrom: f.get('validFrom'), validTo: f.get('validTo'),
            phone: f.get('phone'), remarks: f.get('remarks')
          }
        });
        location.hash = `#/noc/${d.noc.id}`;
        toast('Application submitted to the Principal ✅');
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Submit application';
      }
    });
  });
}

/* ---------------- NOC document (shared HTML preview) ---------------- */

function nocDocHTML(noc) {
  const principalName = noc.decidedByName || (META ? 'Principal' : 'Principal');
  const sig = noc.signature && noc.signature.data
    ? `<div class="sig-img"><img src="${noc.signature.data}" alt="Principal signature"></div>`
    : `<div class="sig-img"></div>`;
  return `
  <div class="noc-doc" id="nocDoc">
    <div class="nd-band">MEGHNAD SAHA INSTITUTE OF TECHNOLOGY</div>
    <div class="nd-strip">Affiliated to MAKAUT, West Bengal &nbsp;|&nbsp; Approved by AICTE &nbsp;|&nbsp; Accredited by NBA</div>
    <div class="nd-inner">
      <h3>NO OBJECTION CERTIFICATE (NOC)</h3>
      <div class="nd-rule"></div>
      <p class="nd-sub">Digitally issued under the authority of the Principal</p>
      <div class="nd-meta">
        <span><strong>Ref:</strong> ${esc(noc.ref)}</span>
        <span><strong>Date:</strong> ${fmtDate(noc.decidedAt || noc.submittedAt)}</span>
      </div>
      <div class="nd-body">
        <p class="nd-sal">To Whom It May Concern,</p>
        <p>This is to certify that <strong>${esc(noc.student.name)}</strong> (Roll No. ${esc(noc.student.roll)}),
          a bonafide student of the ${esc(noc.student.dept)} Department (${esc(noc.student.year)}) at
          Meghnad Saha Institute of Technology, Kolkata, has applied to the Institute for a No Objection
          Certificate for the purpose stated below:</p>
        <dl class="nd-fields">
          <dt>Purpose</dt><dd>${esc(noc.purpose)}</dd>
          <dt>Organization / Place</dt><dd>${esc(noc.organization)}</dd>
          <dt>Validity period</dt><dd>${fmtDate(noc.validFrom)} to ${fmtDate(noc.validTo)}</dd>
          <dt>Student contact</dt><dd>${esc(noc.student.phone || noc.student.email || '—')}</dd>
        </dl>
        <p>The Institute has no objection to the student pursuing the above purpose during the validity
          period, subject to the student strictly observing the rules and regulations of the Institute and
          the University. The conduct and character of the student during the tenure of the course have
          remained satisfactory.</p>
        <p>This certificate is issued at the request of the student and is valid only for the purpose and
          period stated above.${noc.remarks ? `<br><em>Remarks by student: ${esc(noc.remarks)}</em>` : ''}</p>
        <p><em>This document has been generated and digitally signed through the MSIT Digital NOC Portal;
          no physical signature or seal is required for its validity.</em></p>
      </div>
      <div class="nd-signs">
        <div class="nd-sign">
          <div class="sig-img"></div>
          <div class="sig-line">Student's Signature</div>
          <small>${esc(noc.student.roll)}</small>
        </div>
        <div class="nd-seal">
          <span class="seal">MSIT</span>
          <small>Digital seal</small>
        </div>
        <div class="nd-sign">
          ${sig}
          <div class="sig-line">Principal's Signature</div>
          <small>${noc.status === 'approved' ? esc(principalName) + '<br>Principal, MSIT' : 'Awaiting signature'}</small>
        </div>
      </div>
      <div class="nd-foot">
        Issued via MSIT Digital NOC Portal &nbsp;|&nbsp; Ref ${esc(noc.ref)} &nbsp;|&nbsp;
        Generated ${fmtDT(noc.decidedAt)}<br>
        Meghnad Saha Institute of Technology &nbsp;|&nbsp; Techno Complex, Madurdaha, Uchhepota, Kolkata – 700150<br>
        www.msit.edu.in &nbsp;|&nbsp; Any alteration in this document renders it invalid.
      </div>
    </div>
  </div>`;
}

/* ---------------- NOC detail ---------------- */

async function renderNoc(id) {
  document.title = `NOC ${id} · MSIT NOC Portal`;
  setView('<div class="container"><div class="loading">Loading application…</div></div>');
  const { noc } = await api(`/api/noc/${id}`);
  const isPrincipal = ME.role === 'principal';
  const isOwner = noc.studentId === ME.id;

  // timeline
  const tl = [`<li><strong>Application submitted</strong><span>${fmtDT(noc.submittedAt)} · by ${esc(noc.student.name)} (${esc(noc.student.roll)})</span></li>`];
  if (noc.status === 'approved') {
    tl.push(`<li class="green"><strong>Approved &amp; digitally signed</strong><span>${fmtDT(noc.decidedAt)} · ${esc(noc.decidedByName || 'Principal')}</span></li>`);
  } else if (noc.status === 'rejected') {
    tl.push(`<li class="red"><strong>Rejected</strong><span>${fmtDT(noc.decidedAt)} · ${esc(noc.decidedByName || 'Principal')}</span></li>`);
  } else if (noc.status === 'withdrawn') {
    tl.push(`<li class="gray"><strong>Withdrawn by student</strong><span>${fmtDT(noc.decidedAt)}</span></li>`);
  } else {
    tl.push(`<li><strong>Awaiting Principal's signature</strong><span>The Principal has been notified</span></li>`);
  }

  const actions = [];
  if (noc.status === 'approved') {
    actions.push(`<button class="btn btn-primary btn-lg" id="dlBtn">⬇ Download PDF</button>`);
    actions.push(`<button class="btn btn-ghost btn-lg" id="printBtn">🖨 Print</button>`);
  }
  if (isOwner && noc.status === 'pending') {
    actions.push(`<button class="btn btn-danger-ghost btn-lg" id="withdrawBtn">Withdraw</button>`);
  }

  const decisionPanel = isPrincipal && noc.status === 'pending' ? `
    <div class="card panel no-print" style="border-top:4px solid var(--red)">
      <h3>Principal's decision</h3>
      <p class="muted" style="font-size:.92rem">Review the details, then sign digitally to issue this NOC to the student.</p>
      <div class="row">
        <button class="btn btn-primary btn-lg" id="approveBtn">✍ Approve &amp; Sign</button>
        <button class="btn btn-red btn-lg" id="rejectBtn">Reject</button>
      </div>
    </div>` : '';

  const principalNote = isPrincipal && noc.status === 'approved' ? `
    <div class="hint-box no-print" style="margin-top:1rem">
      ✅ <strong>NOC issued.</strong> ${esc(noc.student.name)} can now see and download it from their dashboard.
    </div>` : '';

  setView(`
    <div class="container">
      <div class="page-head no-print">
        <div>
          <p class="muted" style="margin:0"><a href="${isPrincipal ? '#/principal' : '#/dashboard'}">← Back to ${isPrincipal ? 'queue' : 'dashboard'}</a></p>
          <h1>${esc(noc.ref)} ${chip(noc.status)}</h1>
          <p>${esc(noc.purpose)} · ${esc(noc.organization)}</p>
        </div>
        <div class="row" style="display:flex;gap:.7rem;flex-wrap:wrap">${actions.join('')}</div>
      </div>

      <div class="review-grid">
        <div>${nocDocHTML(noc)}</div>
        <div style="display:flex;flex-direction:column;gap:1.1rem">
          ${decisionPanel}
          <div class="card no-print">
            <h3>Status</h3>
            <ul class="timeline">${tl.join('')}</ul>
            ${noc.status === 'rejected' && noc.decisionRemark ? `
              <div class="remark-box"><strong>Remark from the Principal</strong>${esc(noc.decisionRemark)}</div>` : ''}
          </div>
          <div class="card no-print">
            <h3>Application details</h3>
            <dl class="kv">
              <dt>Student</dt><dd>${esc(noc.student.name)}</dd>
              <dt>Roll number</dt><dd>${esc(noc.student.roll)}</dd>
              <dt>Department</dt><dd>${esc(noc.student.dept)}</dd>
              <dt>Year</dt><dd>${esc(noc.student.year)}</dd>
              <dt>Purpose</dt><dd>${esc(noc.purpose)}</dd>
              <dt>Validity</dt><dd>${fmtDate(noc.validFrom)} → ${fmtDate(noc.validTo)}</dd>
              <dt>Contact</dt><dd>${esc(noc.student.phone || noc.student.email || '—')}</dd>
            </dl>
            ${noc.remarks ? `<p class="muted" style="font-size:.88rem;margin-bottom:0"><br><strong>Student remarks:</strong> ${esc(noc.remarks)}</p>` : ''}
          </div>
          ${principalNote}
        </div>
      </div>
    </div>`, () => {
    const dl = $('#dlBtn');
    if (dl) dl.addEventListener('click', () => downloadPdf(noc));
    const pr = $('#printBtn');
    if (pr) pr.addEventListener('click', () => window.print());

    const wd = $('#withdrawBtn');
    if (wd) wd.addEventListener('click', async () => {
      if (!confirm('Withdraw this application? The Principal will no longer see it.')) return;
      try {
        await api(`/api/noc/${noc.id}/withdraw`, { method: 'POST', body: {} });
        toast('Application withdrawn.');
        router();
      } catch (err) { toast(err.message, 'err'); }
    });

    const ap = $('#approveBtn');
    if (ap) ap.addEventListener('click', () => openSignatureModal(noc));

    const rj = $('#rejectBtn');
    if (rj) rj.addEventListener('click', () => openRejectModal(noc));
  });
}

async function downloadPdf(noc) {
  try {
    const res = await fetch(`/api/noc/${noc.id}/pdf`, { credentials: 'same-origin' });
    if (!res.ok) {
      let msg = `Download failed (${res.status})`;
      try { const d = await res.json(); if (d.error) msg = d.error; } catch (e) { /* ignore */ }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `NOC_${String(noc.student.roll).replace(/[^\w-]+/g, '')}_${noc.ref.replace(/[^\w]+/g, '-')}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('NOC PDF downloaded ⬇');
  } catch (err) {
    toast(err.message, 'err');
  }
}

/* ---------------- principal dashboard ---------------- */

async function renderPrincipal(status) {
  document.title = 'Principal dashboard · MSIT NOC Portal';
  const valid = ['pending', 'approved', 'rejected', 'withdrawn', 'all'];
  if (!valid.includes(status)) status = 'pending';
  setView('<div class="container"><div class="loading">Loading queue…</div></div>');

  const [stats, queue] = await Promise.all([
    api('/api/stats'),
    api(`/api/noc/queue?status=${status}`)
  ]);
  const list = queue.list;

  const tabs = [
    ['pending', 'Pending'], ['approved', 'Approved'],
    ['rejected', 'Rejected'], ['withdrawn', 'Withdrawn'], ['all', 'All']
  ].map(([k, label]) => {
    const n = k === 'all' ? stats.total : stats[k];
    return `<a class="tab ${status === k ? 'active' : ''}" href="#/principal?status=${k}">${label} (${n})</a>`;
  }).join('');

  const rows = list.map((n) => `
    <button class="list-row st-${n.status}" data-goto="#/noc/${n.id}" type="button">
      <span>
        <span class="ref">${esc(n.ref)}</span>
        <span class="sub">${esc(n.student.name)} · ${esc(n.student.roll)} · ${esc(n.student.dept)}</span>
      </span>
      <span class="col-hide"><span class="cell-label">Purpose</span><span class="cell-value">${esc(n.purpose)}</span></span>
      <span class="col-hide"><span class="cell-label">Submitted</span><span class="cell-value">${fmtDate(n.submittedAt)}</span></span>
      ${chip(n.status)}
      <span class="muted">→</span>
    </button>`).join('');

  setView(`
    <div class="container">
      <div class="page-head">
        <div>
          <h1>Principal's desk</h1>
          <p>Signed in as <strong>${esc(ME.name)}</strong> · Manage NOC applications</p>
        </div>
        <a class="btn btn-outline" href="#/settings">⚙ Signing settings</a>
      </div>

      <div class="stat-grid">
        <div class="stat s-amber"><strong>${stats.pending}</strong><span>Awaiting signature</span></div>
        <div class="stat s-green"><strong>${stats.approved}</strong><span>Approved</span></div>
        <div class="stat s-red"><strong>${stats.rejected}</strong><span>Rejected</span></div>
        <div class="stat"><strong>${stats.total}</strong><span>Total received</span></div>
      </div>

      <div class="tabs">${tabs}</div>

      ${list.length
        ? `<div class="list">${rows}</div>`
        : `<div class="empty">
             <div class="big">🎉</div>
             <h3>Nothing here</h3>
             <p>${status === 'pending' ? 'No pending applications — the desk is clear!' : 'No applications with this status.'}</p>
           </div>`}
    </div>`);
}

/* ---------------- signature & reject modals ---------------- */

function closeModal() {
  $('#modalRoot').innerHTML = '';
}

function openSignatureModal(noc) {
  const root = $('#modalRoot');
  root.innerHTML = `
    <div class="modal-backdrop" id="sigBackdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="sigTitle">
        <h3 id="sigTitle">✍ Digital signature</h3>
        <p class="muted" style="margin-top:-.3rem;font-size:.92rem">
          Draw your signature below with the mouse, trackpad or finger. It will be embedded in
          <strong>${esc(noc.ref)}</strong> and issued to ${esc(noc.student.name)}.
        </p>
        <p class="sig-pad-label">Signature pad</p>
        <canvas id="sigCanvas" width="560" height="200"></canvas>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="sigClear" type="button">Clear</button>
          <button class="btn btn-ghost" id="sigCancel" type="button">Cancel</button>
          <button class="btn btn-primary" id="sigSign" type="button">Sign &amp; issue NOC</button>
        </div>
      </div>
    </div>`;

  const cv = $('#sigCanvas');
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#122E63';

  let drawing = false;
  let last = null;
  let dirty = false;

  const pos = (e) => {
    const r = cv.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (cv.width / r.width),
      y: (e.clientY - r.top) * (cv.height / r.height)
    };
  };
  const start = (e) => { drawing = true; last = pos(e); cv.setPointerCapture(e.pointerId); };
  const move = (e) => {
    if (!drawing) return;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last = p;
    dirty = true;
  };
  const end = () => { drawing = false; };

  cv.addEventListener('pointerdown', start);
  cv.addEventListener('pointermove', move);
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('pointerleave', end);

  $('#sigClear').addEventListener('click', () => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    dirty = false;
  });
  $('#sigCancel').addEventListener('click', closeModal);
  $('#sigBackdrop').addEventListener('click', (e) => { if (e.target.id === 'sigBackdrop') closeModal(); });

  $('#sigSign').addEventListener('click', async () => {
    if (!dirty) { toast('Please draw your signature first.', 'err'); return; }
    const btn = $('#sigSign');
    btn.disabled = true;
    btn.textContent = 'Signing…';
    try {
      await api(`/api/noc/${noc.id}/decision`, {
        method: 'POST',
        body: {
          action: 'approve',
          signature: {
            data: cv.toDataURL('image/jpeg', 0.92),
            width: cv.width,
            height: cv.height
          }
        }
      });
      closeModal();
      toast('NOC signed & issued to the student ✅');
      router();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
      btn.textContent = 'Sign & issue NOC';
    }
  });
}

function openRejectModal(noc) {
  const root = $('#modalRoot');
  root.innerHTML = `
    <div class="modal-backdrop" id="rjBackdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="rjTitle">
        <h3 id="rjTitle">Reject application</h3>
        <p class="muted" style="margin-top:-.3rem;font-size:.92rem">
          ${esc(noc.ref)} · ${esc(noc.student.name)} (${esc(noc.student.roll)}).<br>
          Your remark will be shown to the student.
        </p>
        <div class="field">
          <label>Reason for rejection <span class="req">*</span></label>
          <textarea id="rjRemark" maxlength="500" placeholder="e.g. Please attach the offer letter and reapply."></textarea>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="rjCancel" type="button">Cancel</button>
          <button class="btn btn-red" id="rjConfirm" type="button">Reject application</button>
        </div>
      </div>
    </div>`;
  $('#rjCancel').addEventListener('click', closeModal);
  $('#rjBackdrop').addEventListener('click', (e) => { if (e.target.id === 'rjBackdrop') closeModal(); });
  $('#rjConfirm').addEventListener('click', async () => {
    const remark = $('#rjRemark').value.trim();
    if (!remark) { toast('Please enter a reason.', 'err'); return; }
    const btn = $('#rjConfirm');
    btn.disabled = true;
    btn.textContent = 'Rejecting…';
    try {
      await api(`/api/noc/${noc.id}/decision`, { method: 'POST', body: { action: 'reject', remark } });
      closeModal();
      toast('Application rejected — student notified.');
      router();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
      btn.textContent = 'Reject application';
    }
  });
}

/* ---------------- settings ---------------- */

function renderSettings() {
  document.title = 'Settings · MSIT NOC Portal';
  const isPrincipal = ME.role === 'principal';
  setView(`
    <div class="container auth-wrap">
      <div class="page-head">
        <div>
          <h1>Account settings</h1>
          <p>${isPrincipal ? 'Your signing identity appears on every issued NOC.' : 'Your profile as registered with the college.'}</p>
        </div>
      </div>
      <div class="card auth-card" style="text-align:left">
        ${isPrincipal ? `
          <form id="profileForm">
            <div class="form-grid">
              <div class="field full">
                <label>Display name for signing <span class="req">*</span></label>
                <input name="name" required maxlength="80" value="${esc(ME.name)}">
                <span class="hint">This name is printed under the signature on every NOC.</span>
              </div>
              <div class="field full">
                <label>Username</label>
                <input value="${esc(ME.username || '')}" disabled>
              </div>
              <div class="field full">
                <label>Email</label>
                <input value="${esc(ME.email || '')}" disabled>
              </div>
            </div>
            <div class="form-actions">
              <button class="btn btn-primary" type="submit">Save changes</button>
              <a class="btn btn-ghost" href="#/principal">Back to dashboard</a>
            </div>
          </form>` : `
          <dl class="kv">
            <dt>Full name</dt><dd>${esc(ME.name)}</dd>
            <dt>Roll number</dt><dd>${esc(ME.roll)}</dd>
            <dt>Department</dt><dd>${esc(ME.dept)}</dd>
            <dt>Year</dt><dd>${esc(ME.year)}</dd>
            <dt>Email</dt><dd>${esc(ME.email || '—')}</dd>
            <dt>Phone</dt><dd>${esc(ME.phone || '—')}</dd>
            <dt>Account type</dt><dd>Student</dd>
          </dl>
          <div class="form-actions">
            <a class="btn btn-primary" href="#/dashboard">Back to dashboard</a>
          </div>
          <div class="hint-box" style="margin-top:1.2rem">
            Need to correct your details? Contact the college office — profile edits are handled by the administration.
          </div>`}
      </div>
    </div>`, () => {
    const f = $('#profileForm');
    if (f) f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = new FormData(f).get('name');
      try {
        const d = await api('/api/auth/profile', { method: 'POST', body: { name } });
        ME = d.user;
        renderNav();
        toast('Signing name updated.');
      } catch (err) { toast(err.message, 'err'); }
    });
  });
}

/* ---------------- global wiring ---------------- */

// data-goto navigation (list rows etc.)
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-goto]');
  if (g) { location.hash = g.dataset.goto; return; }

  // landing anchors
  const a = e.target.closest('a[data-scroll]');
  if (a) {
    e.preventDefault();
    const id = a.dataset.scroll;
    const go = () => {
      if (id === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
      else { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth' }); }
    };
    if (landing().hidden) {
      location.hash = '#/';
      setTimeout(go, 80);
    } else go();
  }
});

// Esc closes modals
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

/* ---------------- PWA ---------------- */

let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  const b = $('#installBtn');
  if (b) b.hidden = false;
});
$('#installBtn').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('#installBtn').hidden = true;
});

/* ---------------- boot ---------------- */

async function boot() {
  document.documentElement.classList.add('js');
  setupReveal();

  // soft shadow on the header once the page scrolls
  const headerEl = document.querySelector('.site-header');
  window.addEventListener('scroll',
    () => headerEl.classList.toggle('scrolled', window.scrollY > 10),
    { passive: true });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  try {
    const m = await api('/api/meta');
    META = m;
  } catch (e) { /* offline first load */ }
  try {
    const d = await api('/api/me');
    ME = d.user || null;
  } catch (e) { /* network error - start signed out */ }

  window.addEventListener('hashchange', router);
  await router();
}

boot();
