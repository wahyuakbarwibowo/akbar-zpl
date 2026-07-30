// ZPL II generator. Barcode/QR encoding is done by the printer's own ^BC/^BQ/^BE
// commands, so no encoder library is needed on this side.

export const MM = (mm, dpi) => Math.round((mm / 25.4) * dpi);

// ^FD data is terminated by ^FS, and ^ ~ \ are control chars. ^FH\ turns on
// hex escapes so we can encode them as \5E etc.
const fd = (s) =>
  String(s ?? '').replace(/[\^~\\]/g, (c) => '\\' + c.charCodeAt(0).toString(16).toUpperCase());

const ROT = { 0: 'N', 90: 'R', 180: 'I', 270: 'B' };

// bwip-js name -> ZPL command builder. Height/module size come from the
// element box so what you drew is what prints.
const BARCODE = {
  code128: (el, d) => `^BY${d.mod}^BC${d.rot},${d.h},N,N,N`,
  code39: (el, d) => `^BY${d.mod}^B3${d.rot},N,${d.h},N,N`,
  ean13: (el, d) => `^BY${d.mod}^BE${d.rot},${d.h},N,N`,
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
  // QR magnification is 1..10 modules-per-dot-cell; derive from the drawn box.
  const mag = Math.min(10, Math.max(1, Math.round(MM(el.w, dpi) / 25)));
  const build = BARCODE[el.symbology] || BARCODE.code128;
  const data = el.symbology === 'qrcode' ? `LA,${fd(el.text)}` : fd(el.text);
  return `${at}${build(el, { h, mod, mag, rot })}^FH\\^FD${data}^FS`;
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
