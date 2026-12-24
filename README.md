# MSIT Digital NOC Portal

**Meghnad Saha Institute of Technology · Kolkata**

A fully digital No Objection Certificate (NOC) system:

> **Student applies → Principal reviews → Principal signs digitally → Student downloads the PDF**

Everything runs in the browser — no scanners, no paper, no office visits. The portal is a
**progressive web app (PWA)**, so it installs and runs identically on:

| Platform | How |
|---|---|
| Windows / macOS / Linux | Any modern browser, or install via the **Install app** button |
| Android | Chrome → menu → **Add to Home screen** (installs like a native app) |
| iOS / iPadOS | Safari → Share → **Add to Home Screen** |

---

## ✨ Features

**Students**
- Register with roll number / sign in securely (scrypt-hashed passwords)
- Apply for an NOC: purpose, organization, validity period, remarks
- Live status tracking: *Pending → Approved / Rejected* with a full timeline
- Principal's remark shown clearly when an application is rejected
- Preview the signed certificate on screen and **download the official PDF** anytime
- Withdraw a pending application

**Principal**
- Single dashboard with pending queue and statistics (pending / approved / rejected / total)
- Filter tabs, full student details on every application
- **Draw a digital signature** with mouse, trackpad or finger — embedded into the PDF with
  a digital seal, reference number and timestamp
- Approve & issue, or reject with a mandatory remark (reaches the student instantly)
- Edit the display name used on all future NOCs (⚙ Signing settings)

**Document**
- Official cream/red/blue letterhead, reference number `MSIT/NOC/YYYY/NNNN`,
  validity dates, student signature line, Principal's signature, digital seal
- Generated on demand as a real PDF — printable, archivable, no external services

---

## 🚀 Quick start (any OS)

Requirements: **Node.js 18+** (no npm install needed — zero dependencies).

```bash
node server.js
```

Open **http://localhost:3000**.

> Windows: `node server.js` in PowerShell/CMD · macOS/Linux: same command in the terminal.

### Demo credentials

| Role | Username | Password |
|---|---|---|
| Principal | `principal` | `msit@2026` |
| Student | `21CS001` | `student@123` |
| Student | `22EC014` | `student@123` |
| Student | `21IT007` | `student@123` |

Two applications are pre-seeded as *pending* so the Principal dashboard has work waiting,
one is pre-signed (downloadable immediately) and one shows the rejection flow.

---

## ⚙️ Configuration

| Env variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `HOST` | `0.0.0.0` | Bind address |
| `DATA_DIR` | `./data` | Where `db.json` lives |
| `PRINCIPAL_PASSWORD` | `msit@2026` | Used **only on first run** (when `data/db.json` is created) |
| `STUDENT_PASSWORD` | `student@123` | Used **only on first run** |
| `PRINCIPAL_NAME` | `Prof. (Dr.) A. K. Mitra` | Used **only on first run** |

**Before real deployment:**

1. Delete `data/db.json` and restart with your own `PRINCIPAL_PASSWORD` / `STUDENT_PASSWORD`
   (or change the Principal password by re-hashing — simplest is to re-seed).
2. The Principal can rename themselves any time from **⚙ Signing settings**.
3. Update the college address / email in `lib/store.js` (`COLLEGE`) and the footer in
   `public/index.html`.
4. Put it behind **HTTPS** (mandatory for PWA install on Android/iOS). Caddy, nginx,
   or your hosting provider's automatic TLS all work.

---

## ☁️ Deploying

### Any VPS (Ubuntu/Debian)

```bash
sudo apt install nodejs npm -y        # or use nvm
git clone <your-repo> msit-noc && cd msit-noc
node server.js                        # test locally
```

Run it under a process manager so it survives reboots:

```bash
# systemd unit /etc/systemd/system/msit-noc.service
[Unit]
Description=MSIT Digital NOC Portal
After=network.target

[Service]
WorkingDirectory=/opt/msit-noc
ExecStart=/usr/bin/node server.js
Environment=PORT=3000
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now msit-noc
```

Then proxy with nginx/Caddy on port 443 (HTTPS) → `127.0.0.1:3000`.

### Docker

```bash
docker build -t msit-noc .
docker run -d -p 3000:3000 -v msit-data:/app/data msit-noc
```

### Render / Railway / Fly.io / any Node host

* Build command: *(none)*
* Start command: `node server.js`
* Expose port `3000` (or set `PORT` to what the platform asks)
* Persist the `data/` folder (disk/volume) so applications survive redeploys.

### Keeping data safe

Everything lives in **`data/db.json`** (users + applications + signatures).
Back it up by copying that one file. Delete it to reset/re-seed the portal.

---

## 🧱 Architecture

```
msit-noc/
├── server.js            # zero-dependency HTTP server: static + JSON API + PDF routes
├── lib/store.js         # JSON database, seeding, scrypt password hashing
├── lib/pdf.js           # minimal PDF 1.4 writer (letterhead + text + JPEG signature)
├── data/
│   ├── db.json          # created on first run (users, applications)
│   └── seed-signature.jpg
├── public/
│   ├── index.html       # landing page + app shell
│   ├── app.js           # SPA: router, dashboards, signature canvas, downloads
│   ├── styles.css       # cream · red · blue design system
│   ├── sw.js            # service worker (offline shell)
│   ├── manifest.webmanifest
│   └── logo.png / icon.png / icon.svg / hero.jpg
├── Dockerfile / Procfile
└── package.json         # no runtime dependencies
```

**API** (all JSON, cookie sessions):

```
POST /api/auth/register | /api/auth/login | /api/auth/logout | /api/auth/profile
GET  /api/me  /api/meta  /api/stats  /api/health
POST /api/noc                      # student submits an application
GET  /api/noc/mine                 # student's own list
GET  /api/noc/queue?status=…       # principal's queue
GET  /api/noc/:id                  # detail (owner or principal)
POST /api/noc/:id/decision         # principal: approve(+signature) / reject(+remark)
POST /api/noc/:id/withdraw         # student cancels a pending application
GET  /api/noc/:id/pdf              # signed NOC as a downloadable PDF
```

**Security notes:** passwords hashed with `scrypt` + per-user salt and `timingSafeEqual`
comparison; opaque HttpOnly `SameSite=Lax` session cookies; JSON body size limits;
path-traversal-safe static serving; role checks on every mutating endpoint.
Signatures must be JPEG data URLs, validated server-side before issue.

---

## 🖨 Printing

Each NOC view has a **Print** button — the print stylesheet strips the site chrome and
prints just the certificate (choose "Save as PDF" in the print dialog if needed).

---

## License

MIT — built for Meghnad Saha Institute of Technology.
