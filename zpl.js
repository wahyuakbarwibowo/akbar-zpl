// ZPL II generator. Barcode/QR encoding is done by the printer's own ^BC/^BQ/^BE
// commands, so no encoder library is needed on this side.

export const MM = (mm, dpi) => Math.round((mm / 25.4) * dpi);

// ^FD data is terminated by ^FS, and ^ ~ \ are control chars. ^FH\ turns on
// hex escapes so we can encode them as \5E etc.
const fd = (s) =>
  String(s ?? '').replace(/[\^~\\]/g, (c) => '\\' + c.charCodeAt(0).toString(16).toUpperCase());

const ROT = { 0: 'N', 90: 'R', 180: 'I', 270: 'B' };

// bwip-js name -> ZPL command builder. Height/module size come from the
// element box so what you drew is what prints. d.hri = interpretation line Y/N.
// ^BC mode A = automatic subset, same packing the on-screen preview uses.
const BARCODE = {
  code128: (el, d) => `^BY${d.mod}^BC${d.rot},${d.h},${d.hri},N,N,A`,
  code39: (el, d) => `^BY${d.mod}^B3${d.rot},N,${d.h},${d.hri},N`,
  ean13: (el, d) => `^BY${d.mod}^BE${d.rot},${d.h},${d.hri},N`,
  qrcode: (el, d) => `^BQ${d.rot},2,${d.mag}`,
  datamatrix: (el, d) => `^BX${d.rot},${d.mod},200`,
};

// Dots per module for 2D codes: the largest size that still fits the drawn box.
// opt.modules(el) returns the real symbol width in modules; without it we assume
// a small symbol. ^BQ only accepts magnification 1..10.
export function module2d(el, opt) {
  const count = opt.modules?.(el) || (el.symbology === 'qrcode' ? 25 : 20);
  const dots = Math.max(1, Math.floor(MM(Math.min(el.w, el.h), opt.dpi) / count));
  return el.symbology === 'qrcode' ? Math.min(10, dots) : dots;
}

// RGBA pixels -> 1-bit ^GF. Dark pixels print.
export function toGf({ data, width, height }, threshold = 128) {
  const row = Math.ceil(width / 8);
  let hex = '';
  for (let y = 0; y < height; y++)
    for (let b = 0; b < row; b++) {
      let byte = 0;
      for (let i = 0; i < 8; i++) {
        const x = b * 8 + i;
        const p = (y * width + x) * 4;
        if (x < width && data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114 < threshold)
          byte |= 128 >> i;
      }
      hex += byte.toString(16).toUpperCase().padStart(2, '0');
    }
  return `^GFA,${row * height},${row * height},${row},${hex}`;
}

export function elementToZpl(el, opt) {
  const { dpi, fontScale } = opt;
  const x = MM(el.x, dpi);
  const y = MM(el.y, dpi);
  const rot = ROT[el.rotation || 0] || 'N';
  const at = `^FO${x},${y}`;

  // opt.raster(el) -> already scaled, rotated RGBA pixels in printer dots
  if (el.type === 'image') {
    if (!opt.raster) throw new Error('Gambar butuh opt.raster');
    return `${at}${toGf(opt.raster(el), el.threshold)}^FS`;
  }

  const [bw, bh] = el.rotation % 180 ? [el.h, el.w] : [el.w, el.h];
  if (el.type === 'box')
    return `${at}^GB${MM(bw, dpi)},${MM(bh, dpi)},${Math.max(1, MM(el.stroke || 0.3, dpi))}^FS`;

  if (el.type === 'text') {
    const h = Math.max(1, Math.round(MM(el.fontSize || 3, dpi) * fontScale));
    return `${at}^A0${rot},${h},0^FH\\^FD${fd(el.text)}^FS`;
  }

  // barcode + qr
  opt.modules?.(el); // throws on data the symbology can't encode, before it reaches paper
  const h = MM(el.h, dpi);
  const mod = el.type === 'qr' ? module2d(el, opt) : Math.max(1, MM(el.moduleWidth || 0.25, dpi));
  const hri = el.hri ? 'Y' : 'N';
  const build = BARCODE[el.symbology] || BARCODE.code128;
  const data = el.symbology === 'qrcode' ? `LA,${fd(el.text)}` : fd(el.text);
  return `${at}${build(el, { h, mod, mag: mod, rot, hri })}^FH\\^FD${data}^FS`;
}

const ROT_BACK = { N: 0, R: 90, I: 180, B: 270 };
const MM_BACK = (dots, dpi) => +((dots / dpi) * 25.4).toFixed(1);

// Hex escapes only apply when the field has ^FH; its default indicator is "_".
const unfd = (s, body) => {
  const fh = /\^FH([^\^])?/.exec(body);
  if (!fh) return String(s ?? '');
  const ind = (fh[1] || '_').replace(/[^\w]/g, '\\$&');
  return String(s ?? '').replace(new RegExp(ind + '([0-9A-Fa-f]{2})', 'g'),
    (_, h) => String.fromCharCode(parseInt(h, 16)));
};

// Code 128 subset switches used outside automatic mode; our export picks the
// subset itself, so left in they would be printed as literal data.
const un128 = (s) => s.replace(/>([05679:;])/g, (_, c) => (c === '0' ? '>' : ''));

// Everything fromZpl understands, plus no-ops. Anything else is reported.
const KNOWN = /^(XA|XZ|PW|LL|LH|CI|SD|MD|PQ|FO|FT|FS|FD|FH|FX|GB|BY|BC|B3|BE|BQ|BX|A.)$/;

// Parses the common label commands: ^FO/^FT positioning, ^GB, ^A* text,
// ^BY (inline or standalone), ^BC/^B3/^BE with HRI flag, ^BQ, ^BX.
// Also reads ~SD/^MD darkness and ^PQ copies into label.darkness/label.copies.
// ponytail: not the full ZPL grammar — ^GF graphics, ^SN serial fields, stored
// formats (^DF/^XF) and exotic symbologies are skipped, but every skipped
// command or field is listed in label.warnings.
export function fromZpl(text, opt = {}) {
  const dpi = opt.dpi || 203;
  const pw = +(/\^PW(\d+)/.exec(text)?.[1] || MM(50, dpi));
  const ll = +(/\^LL(\d+)/.exec(text)?.[1] || MM(25, dpi));
  const label = { w: MM_BACK(pw, dpi), h: MM_BACK(ll, dpi), elements: [] };

  const warn = new Set();
  for (const [, cmd] of text.replace(/\^FD[\s\S]*?(?=\^FS|\^XZ|$)/g, '').matchAll(/[\^~]([A-Z][A-Z0-9@]?)/g))
    if (!KNOWN.test(cmd)) warn.add('^' + cmd);
  if (/\^LH(?!0*,0*(\D|$))/.test(text)) warn.add('^LH (titik origin digeser)');
  if ((text.match(/\^XA/g) || []).length > 1) warn.add('lebih dari satu label dalam file');

  const sd = /[~^]SD(\d+)/.exec(text) || /\^MD(-?\d+)/.exec(text);
  if (sd) label.darkness = +sd[1];
  const pq = /\^PQ(\d+)/.exec(text);
  if (pq && +pq[1] > 1) label.copies = +pq[1];

  // split on ^FO/^FT keeping which one was used; parts[0] is the preamble,
  // then pairs of [delimiter, block]. ^BY may live anywhere before the barcode
  // command, so track the latest module width across blocks.
  let mod = 2; // dots; ZPL default ^BY2
  const parts = text.split(/\^(F[OT])/);
  const pickBy = (s) => { const m = /\^BY(\d+)/.exec(s); if (m) mod = +m[1]; };
  pickBy(parts[0]);

  // Rounded up so exporting again picks the same module size.
  const side2d = (dots, symbology, text, fallback) => {
    let n = fallback;
    try { n = opt.modules?.({ type: 'qr', symbology, text }) || fallback; } catch { /* invalid data */ }
    return Math.ceil((dots * n / dpi) * 254) / 10;
  };

  let id = 1;
  for (let i = 1; i < parts.length; i += 2) {
    const isFT = parts[i] === 'FT';
    const body = '^' + parts[i + 1];
    pickBy(body);
    const xy = /^(\d+),(\d+)/.exec(parts[i + 1]);
    const x = MM_BACK(+(xy?.[1] || 0), dpi);
    let y = MM_BACK(+(xy?.[2] || 0), dpi);
    const data = unfd(/\^FD([\s\S]*?)(?=\^FS|\^XZ|$)/.exec(body)?.[1], body);
    const moduleWidth = MM_BACK(mod, dpi);

    let m;
    if ((m = /\^GB(\d+),(\d+),(\d+)/.exec(body))) {
      label.elements.push({ id: id++, type: 'box', x, y,
        w: MM_BACK(+m[1], dpi), h: MM_BACK(+m[2], dpi), stroke: MM_BACK(+m[3], dpi), rotation: 0 });
    } else if ((m = /\^A[0-9A-Z@]([NRIB]),(\d+)/.exec(body))) {
      const fontSize = MM_BACK(+m[2], dpi);
      // ^FT anchors text at its baseline (bottom); ^FO at the top-left.
      if (isFT) y = Math.max(0, +(y - fontSize).toFixed(1));
      label.elements.push({ id: id++, type: 'text', x, y,
        w: Math.max(10, +(fontSize * 0.6 * data.length).toFixed(1)), h: fontSize,
        fontSize, rotation: ROT_BACK[m[1]] ?? 0, text: data });
    } else if ((m = /\^(BC|BE)([NRIB]),(\d+),?([YN])?/.exec(body))) {
      const h = MM_BACK(+m[3], dpi);
      const mode = m[1] === 'BC' ? /\^BC(?:[^,^]*,){5}([UAD])/.exec(body)?.[1] : 'A';
      if (mode === 'U' || mode === 'D' || (!mode && />[1-48]/.test(data)))
        warn.add('Code 128 mode khusus / GS1 (FNC1)');
      label.elements.push({ id: id++, type: 'barcode',
        symbology: m[1] === 'BC' ? 'code128' : 'ean13', x, y: isFT ? Math.max(0, +(y - h).toFixed(1)) : y,
        w: MM_BACK(mod * 60, dpi), h, moduleWidth,
        rotation: ROT_BACK[m[2]] ?? 0, text: mode ? data : un128(data), hri: m[4] === 'Y' });
    } else if ((m = /\^B3([NRIB]),[YN]?,(\d+),?([YN])?/.exec(body))) {
      const h = MM_BACK(+m[2], dpi);
      label.elements.push({ id: id++, type: 'barcode', symbology: 'code39',
        x, y: isFT ? Math.max(0, +(y - h).toFixed(1)) : y,
        w: MM_BACK(mod * 60, dpi), h, moduleWidth,
        rotation: ROT_BACK[m[1]] ?? 0, text: data, hri: m[3] === 'Y' });
    } else if ((m = /\^BQ([NRIB]),\d+,(\d+)/.exec(body))) {
      const text = data.replace(/^[A-Z][AM],/, '');
      const side = side2d(+m[2], 'qrcode', text, 25);
      label.elements.push({ id: id++, type: 'qr', symbology: 'qrcode', x,
        y: isFT ? Math.max(0, +(y - side).toFixed(1)) : y,
        w: side, h: side, rotation: ROT_BACK[m[1]] ?? 0,
        text });
    } else if ((m = /\^BX([NRIB]),(\d+),/.exec(body))) {
      const side = side2d(+m[2], 'datamatrix', data, 20);
      label.elements.push({ id: id++, type: 'qr', symbology: 'datamatrix', x,
        y: isFT ? Math.max(0, +(y - side).toFixed(1)) : y,
        w: side, h: side, rotation: ROT_BACK[m[1]] ?? 0, text: data });
    } else if (/\^FD/.test(body)) {
      warn.add(`teks/data "${data.slice(0, 30)}"`);
    }
  }
  label.warnings = [...warn];
  return label;
}

export function toZpl(label, opt = {}) {
  const o = { dpi: 203, fontScale: 1, copies: 1, darkness: null, ...opt };
  const head = [
    '^XA',
    `^PW${MM(label.w, o.dpi)}`,
    `^LL${MM(label.h, o.dpi)}`,
    '^LH0,0',
    '^CI28', // UTF-8
    o.darkness != null ? `~SD${String(o.darkness).padStart(2, '0')}` : null,
  ].filter(Boolean);
  const body = label.elements.map((el) => elementToZpl(el, o));
  const tail = [o.copies > 1 ? `^PQ${o.copies}` : null, '^XZ'].filter(Boolean);
  return [...head, ...body, ...tail].join('\n');
}

// CSV -> [{ column: value }]. Handles quotes, BOM and the ; or tab separators
// Excel writes depending on locale.
export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const sep = [';', '\t', ','].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  if (quoted) throw new Error('CSV rusak: tanda kutip tidak ditutup');
  rows.at(-1).push(cell.replace(/\r$/, ''));
  const [head, ...body] = rows.filter((r) => r.some((v) => v.trim()));
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

// "0099" + 1 -> "0100"; prefix and zero padding are kept.
export function serialAt(start, n) {
  const m = /^(.*?)(\d+)$/.exec(String(start));
  if (!m) throw new Error('Nomor awal harus diakhiri angka, mis. SN-0001');
  return m[1] + String(BigInt(m[2]) + BigInt(n)).padStart(m[2].length, '0');
}

const SERIAL = /\{\{\s*no\s*\}\}/;
export const usesSerial = (label) => label.elements.some((e) => SERIAL.test(e.text || ''));

// Fill {{column}} from a CSV row and {{no}} from the running number.
export function fillLabel(label, row, n = 0) {
  return { ...label, elements: label.elements.map((el) => (el.text == null ? el : {
    ...el,
    text: String(el.text).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, k) => {
      if (k === 'no') return serialAt(label.serial || '1', n);
      if (!row || !Object.hasOwn(row, k)) throw new Error(`Kolom {{${k}}} tidak ada di data CSV`);
      return row[k];
    }),
  })) };
}

// One ^XA..^XZ per CSV row (copies each). Without CSV, a serial label gets
// `copies` consecutive numbers; a plain label uses ^PQ.
// ponytail: images are repeated in every format; store once with ~DG/^XG if
// big batches get slow to send.
export function toZplBatch(label, rows, opt = {}) {
  const copies = opt.copies || 1;
  const serial = usesSerial(label);
  const one = (row, n, c) => {
    try { return toZpl(fillLabel(label, row, n), { ...opt, copies: c }); }
    catch (e) { throw new Error(`Label ke-${n + 1}: ${e.message || e}`); }
  };
  if (rows) {
    if (!rows.length) throw new Error('Data CSV kosong');
    return { zpl: rows.map((r, i) => one(r, i, copies)).join('\n'), total: rows.length * copies, serials: serial ? rows.length : 0 };
  }
  if (serial)
    return { zpl: Array.from({ length: copies }, (_, i) => one(null, i, 1)).join('\n'), total: copies, serials: copies };
  return { zpl: one(null, 0, copies), total: copies, serials: 0 };
}
