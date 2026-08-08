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
const BARCODE = {
  code128: (el, d) => `^BY${d.mod}^BC${d.rot},${d.h},${d.hri},N,N`,
  code39: (el, d) => `^BY${d.mod}^B3${d.rot},N,${d.h},${d.hri},N`,
  ean13: (el, d) => `^BY${d.mod}^BE${d.rot},${d.h},${d.hri},N`,
  qrcode: (el, d) => `^BQ${d.rot},2,${d.mag}`,
  datamatrix: (el, d) => `^BX${d.rot},${d.mod},200`,
};

export function elementToZpl(el, opt) {
  const { dpi, fontScale } = opt;
  const x = MM(el.x, dpi);
  const y = MM(el.y, dpi);
  const rot = ROT[el.rotation || 0] || 'N';
  const at = `^FO${x},${y}`;

  if (el.type === 'box')
    return `${at}^GB${MM(el.w, dpi)},${MM(el.h, dpi)},${Math.max(1, MM(el.stroke || 0.3, dpi))}^FS`;

  if (el.type === 'text') {
    const h = Math.max(1, Math.round(MM(el.fontSize || 3, dpi) * fontScale));
    return `${at}^A0${rot},${h},0^FH\\^FD${fd(el.text)}^FS`;
  }

  // barcode + qr
  const h = MM(el.h, dpi);
  const mod = Math.max(1, MM(el.moduleWidth || 0.25, dpi));
  const hri = el.hri ? 'Y' : 'N';
  // QR magnification is 1..10 modules-per-dot-cell; derive from the drawn box.
  const mag = Math.min(10, Math.max(1, Math.round(MM(el.w, dpi) / 25)));
  const build = BARCODE[el.symbology] || BARCODE.code128;
  const data = el.symbology === 'qrcode' ? `LA,${fd(el.text)}` : fd(el.text);
  return `${at}${build(el, { h, mod, mag, rot, hri })}^FH\\^FD${data}^FS`;
}

const ROT_BACK = { N: 0, R: 90, I: 180, B: 270 };
const MM_BACK = (dots, dpi) => +((dots / dpi) * 25.4).toFixed(1);

const unfd = (s) =>
  String(s ?? '').replace(/\\([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

// Parses the common label commands: ^FO/^FT positioning, ^GB, ^A* text,
// ^BY (inline or standalone), ^BC/^B3/^BE with HRI flag, ^BQ, ^BX.
// Also reads ~SD/^MD darkness and ^PQ copies into label.darkness/label.copies.
// ponytail: not the full ZPL grammar — ^GF graphics, ^SN serial fields, stored
// formats (^DF/^XF) and exotic symbologies are skipped silently.
export function fromZpl(text, opt = {}) {
  const dpi = opt.dpi || 203;
  const pw = +(/\^PW(\d+)/.exec(text)?.[1] || MM(50, dpi));
  const ll = +(/\^LL(\d+)/.exec(text)?.[1] || MM(25, dpi));
  const label = { w: MM_BACK(pw, dpi), h: MM_BACK(ll, dpi), elements: [] };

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

  let id = 1;
  for (let i = 1; i < parts.length; i += 2) {
    const isFT = parts[i] === 'FT';
    const body = '^' + parts[i + 1];
    pickBy(body);
    const xy = /^(\d+),(\d+)/.exec(parts[i + 1]);
    const x = MM_BACK(+(xy?.[1] || 0), dpi);
    let y = MM_BACK(+(xy?.[2] || 0), dpi);
    const data = unfd(/\^FD([\s\S]*?)(?=\^FS|\^XZ|$)/.exec(body)?.[1]);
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
      label.elements.push({ id: id++, type: 'barcode',
        symbology: m[1] === 'BC' ? 'code128' : 'ean13', x, y: isFT ? Math.max(0, +(y - h).toFixed(1)) : y,
        w: MM_BACK(mod * 60, dpi), h, moduleWidth,
        rotation: ROT_BACK[m[2]] ?? 0, text: data, hri: m[4] === 'Y' });
    } else if ((m = /\^B3([NRIB]),[YN]?,(\d+),?([YN])?/.exec(body))) {
      const h = MM_BACK(+m[2], dpi);
      label.elements.push({ id: id++, type: 'barcode', symbology: 'code39',
        x, y: isFT ? Math.max(0, +(y - h).toFixed(1)) : y,
        w: MM_BACK(mod * 60, dpi), h, moduleWidth,
        rotation: ROT_BACK[m[1]] ?? 0, text: data, hri: m[3] === 'Y' });
    } else if ((m = /\^BQ([NRIB]),\d+,(\d+)/.exec(body))) {
      const side = MM_BACK(+m[2] * 25, dpi);
      label.elements.push({ id: id++, type: 'qr', symbology: 'qrcode', x,
        y: isFT ? Math.max(0, +(y - side).toFixed(1)) : y,
        w: side, h: side, rotation: ROT_BACK[m[1]] ?? 0,
        text: data.replace(/^[A-Z]A,/, '') });
    } else if ((m = /\^BX([NRIB]),(\d+),/.exec(body))) {
      const side = MM_BACK(+m[2] * 20, dpi);
      label.elements.push({ id: id++, type: 'qr', symbology: 'datamatrix', x,
        y: isFT ? Math.max(0, +(y - side).toFixed(1)) : y,
        w: side, h: side, rotation: ROT_BACK[m[1]] ?? 0, text: data });
    }
  }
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
