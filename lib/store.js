'use strict';
/**
 * MSIT Digital NOC Portal - data layer.
 * Zero-dependency JSON store with atomic writes. Delete data/db.json to re-seed.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SEED_SIG = path.join(DATA_DIR, 'seed-signature.jpg');

const DEPARTMENTS = [
  'Computer Science & Engineering',
  'CSE (AI & ML)',
  'CSE (Data Science)',
  'CSE (Cyber Security)',
  'CSE (IoT)',
  'Computer Science & Business Systems',
  'Electronics & Communication Engineering',
  'Electrical Engineering',
  'Information Technology',
  'Mechanical Engineering',
  'Civil Engineering',
  'AI & Data Science',
  'Master of Computer Applications (MCA)',
  'Master of Business Administration (MBA)',
  'M.Tech'
];

const YEARS = [
  '1st Year', '2nd Year', '3rd Year', '4th Year',
  'M.Tech 1st Year', 'M.Tech 2nd Year',
  'MCA 1st Year', 'MCA 2nd Year',
  'MBA 1st Year', 'MBA 2nd Year'
];

const PURPOSES = [
  'Higher Studies',
  'Employment',
  'Passport / Visa',
  'Bank / Loan',
  'Sports / Cultural Event',
  'Internship',
  'Other'
];

const COLLEGE = {
  name: 'Meghnad Saha Institute of Technology',
  short: 'MSIT',
  address: 'Techno Complex, Madurdaha, Beside NRI Complex, Uchhepota, Kolkata - 700150, West Bengal',
  affiliation: 'Affiliated to MAKAUT, West Bengal  |  Approved by AICTE  |  Accredited by NBA',
  website: 'www.msit.edu.in',
  established: 2001
};

/* ---------------- password hashing (scrypt) ---------------- */

function hashPassword(password, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, user) {
  if (!user || !user.salt || !user.hash) return false;
  try {
    const candidate = crypto.scryptSync(String(password), user.salt, 64);
    const expected = Buffer.from(user.hash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  } catch (e) {
    return false;
  }
}

/* ---------------- helpers ---------------- */

function jpegSize(buf) {
  // Scan JPEG markers for SOF0/1/2 dimensions.
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

/* ---------------- seed ---------------- */

function seed() {
  const now = new Date();
  const iso = (d) => new Date(d).toISOString();
  const y = now.getFullYear();

  let signature = null;
  try {
    const buf = fs.readFileSync(SEED_SIG);
    const size = jpegSize(buf) || { width: 900, height: 320 };
    signature = {
      data: 'data:image/jpeg;base64,' + buf.toString('base64'),
      width: size.width,
      height: size.height
    };
  } catch (e) {
    signature = null;
  }

  const studentPass = hashPassword(process.env.STUDENT_PASSWORD || 'student@123');
  const mkStudent = (roll, name, dept, year, email, phone) => ({
    id: 'u_' + roll.toLowerCase(),
    role: 'student',
    roll,
    name,
    dept,
    year,
    email,
    phone,
    salt: studentPass.salt,
    hash: studentPass.hash,
    createdAt: iso(now)
  });

  const principalPass = hashPassword(process.env.PRINCIPAL_PASSWORD || 'msit@2026');
  const users = [
    {
      id: 'principal',
      role: 'principal',
      username: 'principal',
      name: process.env.PRINCIPAL_NAME || 'Prof. (Dr.) A. K. Mitra',
      email: 'principal@msit.edu.in',
      salt: principalPass.salt,
      hash: principalPass.hash,
      createdAt: iso(now)
    },
    mkStudent('21CS001', 'Ananya Sharma', 'Computer Science & Engineering', '3rd Year', 'ananya.sharma@msit.edu.in', '9830010001'),
    mkStudent('22EC014', 'Rahul Das', 'Electronics & Communication Engineering', '2nd Year', 'rahul.das@msit.edu.in', '9830010002'),
    mkStudent('21IT007', 'Sneha Roy', 'Information Technology', '3rd Year', 'sneha.roy@msit.edu.in', '9830010003')
  ];

  const snap = (u) => ({ name: u.name, roll: u.roll, dept: u.dept, year: u.year, email: u.email, phone: u.phone });
  const [principal, s1, s2, s3] = users;

  const applications = [
    {
      id: 1,
      ref: `MSIT/NOC/${y}/0001`,
      studentId: s1.id,
      student: snap(s1),
      purpose: 'Higher Studies',
      organization: 'University of Illinois Urbana-Champaign, USA',
      validFrom: `${y + 1}-07-01`,
      validTo: `${y + 2}-06-30`,
      remarks: 'Required for the I-20 and student visa application process.',
      status: 'approved',
      submittedAt: iso(new Date(y, 11, 10, 10, 15)),
      decidedAt: iso(new Date(y, 11, 12, 15, 40)),
      decidedBy: principal.id,
      decidedByName: principal.name,
      decisionRemark: '',
      signature
    },
    {
      id: 2,
      ref: `MSIT/NOC/${y}/0002`,
      studentId: s2.id,
      student: snap(s2),
      purpose: 'Employment',
      organization: 'Tata Consultancy Services Ltd., Kolkata',
      validFrom: `${y + 1}-01-15`,
      validTo: `${y + 1}-04-14`,
      remarks: 'Background verification for the on-campus placement offer.',
      status: 'pending',
      submittedAt: iso(new Date(y, 11, 21, 9, 5)),
      decidedAt: null,
      decidedBy: null,
      decidedByName: null,
      decisionRemark: '',
      signature: null
    },
    {
      id: 3,
      ref: `MSIT/NOC/${y}/0003`,
      studentId: s3.id,
      student: snap(s3),
      purpose: 'Passport / Visa',
      organization: 'Regional Passport Office, Kolkata',
      validFrom: `${y}-12-24`,
      validTo: `${y + 1}-06-23`,
      remarks: 'Fresh passport application - parental consent on record.',
      status: 'pending',
      submittedAt: iso(new Date(y, 11, 23, 18, 30)),
      decidedAt: null,
      decidedBy: null,
      decidedByName: null,
      decisionRemark: '',
      signature: null
    },
    {
      id: 4,
      ref: `MSIT/NOC/${y}/0004`,
      studentId: s1.id,
      student: snap(s1),
      purpose: 'Bank / Loan',
      organization: 'State Bank of India, Uchhepota Branch',
      validFrom: `${y}-12-01`,
      validTo: `${y}-12-31`,
      remarks: 'Education loan sanction - institute NOC required by the bank.',
      status: 'rejected',
      submittedAt: iso(new Date(y, 11, 5, 12, 0)),
      decidedAt: iso(new Date(y, 11, 6, 11, 20)),
      decidedBy: principal.id,
      decidedByName: principal.name,
      decisionRemark: 'Please attach the loan sanction letter from the bank and reapply.',
      signature: null
    }
  ];

  return {
    version: 1,
    secret: crypto.randomBytes(32).toString('hex'),
    seqUser: 10,
    seqNoc: 4,
    users,
    applications
  };
}

/* ---------------- persistence ---------------- */

let db = null;

function load() {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    db = seed();
    save();
  } else {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  }
  return db;
}

function save() {
  if (!db) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

function nextUserId() {
  load();
  db.seqUser = (db.seqUser || 0) + 1;
  return 'u' + db.seqUser;
}

function nextNocId() {
  load();
  db.seqNoc = (db.seqNoc || 0) + 1;
  return db.seqNoc;
}

module.exports = {
  load,
  save,
  nextUserId,
  nextNocId,
  hashPassword,
  verifyPassword,
  jpegSize,
  DEPARTMENTS,
  YEARS,
  PURPOSES,
  COLLEGE,
  DB_FILE
};
