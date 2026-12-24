'use strict';
/**
 * Minimal dependency-free PDF 1.4 writer for MSIT No Objection Certificates.
 * Produces a single A4 page with the college letterhead, NOC text,
 * the Principal's drawn signature (JPEG) and a digital seal.
 */

const W = 595;   // A4 width  (pt)
const H = 842;   // A4 height (pt)

const C = {
  cream: '0.984 0.961 0.902',
  red:   '0.757 0.153 0.176',
  blue:  '0.078 0.314 0.620',
  navy:  '0.047 0.176 0.353',
  ink:   '0.150 0.160 0.200',
  gray:  '0.430 0.410 0.360',
  white: '1 1 1'
};

function esc(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/** Reduce a string to printable ASCII safe for the built-in Helvetica font. */
function ansi(s) {
  return String(s)
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2022\u25CF\u25CB\u00B7]/g, ' - ')
    .replace(/[\u20B9\u20A8]/g, 'Rs.')
    .replace(/\u2122/g, '(TM)')
    .replace(/\u2011/g, '-')
    .replace(/[^\x20-\x7E]/g, '');
}

const F_FACTOR = { F1: 0.512, F2: 0.548, F3: 0.512 };

function approxWidth(text, size, font) {
  return String(text).length * size * (F_FACTOR[font] || 0.512);
}

function wrap(text, size, font, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (approxWidth(t, size, font) > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = t;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d)) return '-';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

function fmtDateTime(iso) {
  const d = iso ? new Date(iso) : new Date();
  return d.toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' });
}

/* ---------------- content stream ---------------- */

function circleOps(add, cx, cy, r, color, lw) {
  const k = 0.5522847 * r;
  add(`${color} RG ${lw} w`);
  add(`${(cx + r).toFixed(2)} ${cy.toFixed(2)} m`);
  add(`${(cx + r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx + k).toFixed(2)} ${(cy + r).toFixed(2)} ${cx.toFixed(2)} ${(cy + r).toFixed(2)} c`);
  add(`${(cx - k).toFixed(2)} ${(cy + r).toFixed(2)} ${(cx - r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx - r).toFixed(2)} ${cy.toFixed(2)} c`);
  add(`${(cx - r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx - k).toFixed(2)} ${(cy - r).toFixed(2)} ${cx.toFixed(2)} ${(cy - r).toFixed(2)} c`);
  add(`${(cx + k).toFixed(2)} ${(cy - r).toFixed(2)} ${(cx + r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx + r).toFixed(2)} ${cy.toFixed(2)} c`);
  add('S');
}

/**
 * Build a complete PDF buffer for one NOC.
 * @param {object} noc    NOC record (with student snapshot + signature data URL)
 * @param {object} opts   { principalName }
 * @returns {Buffer}
 */
function buildNocPDF(noc, opts = {}) {
  const principalName = opts.principalName || 'Principal';
  const student = noc.student || {};
  const ops = [];
  const add = (s) => ops.push(s);

  const fillRect = (x, y, w, h, color) => add(`${color} rg ${x} ${y} ${w} ${h} re f`);
  const strokeRect = (x, y, w, h, color, lw) => add(`${color} RG ${lw} w ${x} ${y} ${w} ${h} re S`);
  const line = (x1, y1, x2, y2, color, lw) => add(`${color} RG ${lw} w ${x1} ${y1} m ${x2} ${y2} l S`);

  function text(x, y, str, o = {}) {
    const size = o.size || 10;
    const font = o.font || 'F1';
    const color = o.color || C.ink;
    const align = o.align || 'left';
    const s = ansi(str);
    let tx = x;
    if (align === 'center') tx = x - approxWidth(s, size, font) / 2;
    else if (align === 'right') tx = x - approxWidth(s, size, font);
    add(`${color} rg`);
    add(`BT /${font} ${size} Tf 1 0 0 1 ${tx.toFixed(2)} ${y.toFixed(2)} Tm (${esc(s)}) Tj ET`);
  }

  /* ---- paper & borders ---- */
  fillRect(0, 0, W, H, C.cream);
  strokeRect(18, 18, W - 36, H - 36, C.red, 2.2);
  strokeRect(25, 25, W - 50, H - 50, C.blue, 0.8);

  /* ---- letterhead ---- */
  const bandY = H - 84;      // 758
  const bandH = 48;
  fillRect(27, bandY, W - 54, bandH, C.red);
  text(W / 2, bandY + 30, 'MEGHNAD SAHA INSTITUTE OF TECHNOLOGY', { size: 16.5, font: 'F2', color: C.cream, align: 'center' });

  const stripY = bandY - 19; // 739
  fillRect(27, stripY, W - 54, 19, C.blue);
  text(W / 2, stripY + 6.5, 'Affiliated to MAKAUT, West Bengal  |  Approved by AICTE  |  Accredited by NBA', { size: 8.5, color: C.cream, align: 'center' });

  /* ---- title ---- */
  text(W / 2, 706, 'NO OBJECTION CERTIFICATE (NOC)', { size: 15, font: 'F2', color: C.navy, align: 'center' });
  text(W / 2, 690, 'Digitally issued under the authority of the Principal', { size: 8.5, font: 'F3', color: C.gray, align: 'center' });
  line(170, 681, W - 170, 681, C.red, 1.4);

  /* ---- reference / date / salutation ---- */
  const MX = 48;
  const MAXW = W - 2 * MX;
  text(W - MX, 664, `Ref: ${noc.ref}`, { size: 9, font: 'F2', color: C.blue, align: 'right' });
  text(W - MX, 651, `Date: ${fmtDate(noc.decidedAt || noc.submittedAt)}`, { size: 9, color: C.gray, align: 'right' });
  text(MX, 664, 'To Whom It May Concern,', { size: 11, font: 'F2', color: C.ink });

  /* ---- body ---- */
  let y = 636;
  const lh = 15.2;

  function para(str, o = {}) {
    const size = o.size || 10.5;
    const font = o.font || 'F1';
    const color = o.color || C.ink;
    const gap = o.gap === undefined ? 7 : o.gap;
    for (const ln of wrap(str, size, font, o.width || MAXW)) {
      text(o.x || MX, y, ln, { size, font, color });
      y -= lh;
    }
    y -= gap;
  }

  function field(label, value, vx, width) {
    text(MX, y, label + ':', { size: 10, font: 'F2', color: C.navy });
    const lines = wrap(String(value || '-'), 10, 'F1', width);
    text(vx, y, lines[0] || '', { size: 10, color: C.ink });
    y -= lh;
    for (let i = 1; i < lines.length; i++) {
      text(vx, y, lines[i], { size: 10, color: C.ink });
      y -= lh;
    }
  }

  para(`This is to certify that ${student.name} (Roll No. ${student.roll}), a bonafide student of the ${student.dept} Department (${student.year}) at Meghnad Saha Institute of Technology, Kolkata, has applied to the Institute for a No Objection Certificate for the purpose stated below:`);

  field('Purpose', noc.purpose, 210, W - MX - 210);
  field('Organization / Place', noc.organization, 210, W - MX - 210);
  field('Validity Period', `${fmtDate(noc.validFrom)} to ${fmtDate(noc.validTo)}`, 210, W - MX - 210);
  field('Student Contact', student.phone || student.email || '-', 210, W - MX - 210);
  y -= 4;

  para('The Institute has no objection to the student pursuing the above purpose during the validity period, subject to the student strictly observing the rules and regulations of the Institute and the University. The conduct and character of the student during the tenure of the course have remained satisfactory.', { gap: 8 });
  para('This certificate is issued at the request of the student and is valid only for the purpose and period stated above. It is not valid for any other purpose.', { gap: 8 });
  para('This document has been generated and digitally signed through the MSIT Digital NOC Portal; no physical signature or seal is required for its validity.', { gap: 0 });

  const ruleY = Math.min(326, y - 10);
  line(MX, ruleY, W - MX, ruleY, C.blue, 0.7);

  /* ---- signature zone ---- */
  const sigLineY = 196;

  // Principal signature (right)
  const rX1 = 400, rX2 = W - MX;
  let sigImg = null;
  if (noc.signature && typeof noc.signature.data === 'string' && noc.signature.data.startsWith('data:image/jpeg')) {
    try {
      const b64 = noc.signature.data.split(',')[1] || '';
      const jpeg = Buffer.from(b64, 'base64');
      if (jpeg.length > 128 && jpeg[0] === 0xff && jpeg[1] === 0xd8) {
        const iw = Number(noc.signature.width) || 0;
        const ih = Number(noc.signature.height) || 0;
        const dispW = 140;
        const ratio = iw > 0 && ih > 0 ? ih / iw : 0.42;
        const dispH = Math.min(72, Math.max(28, dispW * ratio));
        sigImg = {
          jpeg,
          width: iw || Math.round(jpeg.length / 3),
          height: ih || Math.round((iw || 800) * 0.42),
          x: rX1 + (rX2 - rX1 - dispW) / 2,
          y: sigLineY + 3,
          dw: dispW,
          dh: dispH
        };
      }
    } catch (e) { /* fall through to plain line */ }
  }
  line(rX1, sigLineY, rX2, sigLineY, C.ink, 1);
  text((rX1 + rX2) / 2, sigLineY - 14, "Principal's Signature", { size: 9.5, font: 'F2', color: C.ink, align: 'center' });
  text((rX1 + rX2) / 2, sigLineY - 27, principalName, { size: 9, color: C.navy, align: 'center' });
  text((rX1 + rX2) / 2, sigLineY - 39, 'Principal, MSIT', { size: 8.5, font: 'F3', color: C.gray, align: 'center' });

  // Student signature (left)
  const lX1 = MX, lX2 = 210;
  line(lX1, sigLineY, lX2, sigLineY, C.ink, 1);
  text((lX1 + lX2) / 2, sigLineY - 14, "Student's Signature", { size: 9.5, font: 'F2', color: C.ink, align: 'center' });
  text((lX1 + lX2) / 2, sigLineY - 27, student.roll || '', { size: 9, color: C.navy, align: 'center' });

  // Digital seal (centre)
  const cx = 305, cy = 228;
  circleOps(add, cx, cy, 42, C.red, 2);
  circleOps(add, cx, cy, 34, C.blue, 0.9);
  text(cx, cy + 8, 'DIGITAL', { size: 6.5, font: 'F2', color: C.red, align: 'center' });
  text(cx, cy - 4, 'MSIT', { size: 15, font: 'F2', color: C.blue, align: 'center' });
  text(cx, cy - 16, 'PRINCIPAL', { size: 6.5, font: 'F2', color: C.red, align: 'center' });
  text(cx, 172, 'DIGITAL SEAL & SIGNATURE', { size: 7, font: 'F2', color: C.gray, align: 'center' });

  /* ---- footer ---- */
  line(MX, 120, W - MX, 120, C.blue, 0.5);
  text(W / 2, 106, `Issued via MSIT Digital NOC Portal  |  Ref ${noc.ref}  |  Generated ${fmtDateTime(noc.decidedAt)}`, { size: 7.5, color: C.gray, align: 'center' });
  text(W / 2, 94, 'Meghnad Saha Institute of Technology  |  Techno Complex, Madurdaha, Uchhepota, Kolkata - 700150', { size: 7.5, color: C.gray, align: 'center' });
  text(W / 2, 82, 'www.msit.edu.in  |  Any alteration in this document renders it invalid.', { size: 7.5, color: C.gray, align: 'center' });

  /* ---------------- assemble PDF ---------------- */

  const contentBuf = Buffer.from(ops.join('\n'), 'latin1');

  const bodies = [];
  bodies.push(Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'latin1'));                                             // 1
  bodies.push(Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>', 'latin1'));                                      // 2
  const xobj = sigImg ? '/XObject << /Im1 8 0 R >>' : '';
  bodies.push(Buffer.from(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> ${xobj} >> /Contents 4 0 R >>`,
    'latin1'
  ));                                                                                                                   // 3
  bodies.push(Buffer.concat([
    Buffer.from(`<< /Length ${contentBuf.length} >>\nstream\n`, 'latin1'),
    contentBuf,
    Buffer.from('\nendstream', 'latin1')
  ]));                                                                                                                  // 4
  bodies.push(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', 'latin1')); // 5
  bodies.push(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>', 'latin1')); // 6
  bodies.push(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>', 'latin1')); // 7
  if (sigImg) {
    bodies.push(Buffer.concat([
      Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width ${sigImg.width} /Height ${sigImg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${sigImg.jpeg.length} >>\nstream\n`,
        'latin1'
      ),
      sigImg.jpeg,
      Buffer.from('\nendstream', 'latin1')
    ]));                                                                                                                // 8
  }

  let out = Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1');
  const offsets = [0];
  bodies.forEach((body, i) => {
    offsets.push(out.length);
    out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
  });

  const xrefStart = out.length;
  let xref = `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= bodies.length; i++) {
    xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  xref += `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  out = Buffer.concat([out, Buffer.from(xref, 'latin1')]);

  return out;
}

module.exports = { buildNocPDF, fmtDate };
