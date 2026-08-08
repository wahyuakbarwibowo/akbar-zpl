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

// ponytail: parses only the commands elementToZpl emits (^FO/^GB/^A0/^BY+^BC|^B3|^BE/^BQ/^BX),
// not the full ZPL grammar — ZPL from other tools may carry commands this misses.
export function fromZpl(text, opt = {}) {
  const dpi = opt.dpi || 203;
  const pw = +(/\^PW(\d+)/.exec(text)?.[1] || MM(50, dpi));
  const ll = +(/\^LL(\d+)/.exec(text)?.[1] || MM(25, dpi));
  const label = { w: MM_BACK(pw, dpi), h: MM_BACK(ll, dpi), elements: [] };

  const blocks = text.split('^FO').slice(1);
  let id = 1;
  for (const block of blocks) {
    const [xy, ...rest] = block.split('^');
    const body = '^' + rest.join('^');
    const [xs, ys] = xy.split(',');
    const x = MM_BACK(+xs, dpi);
    const y = MM_BACK(+ys, dpi);
    const fd = /\^FD(.*?)\^FS/.exec(body)?.[1];

    let m;
    if ((m = /\^GB(\d+),(\d+),(\d+)/.exec(body))) {
      label.elements.push({ id: id++, type: 'box', x, y,
        w: MM_BACK(+m[1], dpi), h: MM_BACK(+m[2], dpi), stroke: MM_BACK(+m[3], dpi), rotation: 0 });
    } else if ((m = /\^A0(\w),(\d+),(\d+)/.exec(body))) {
      label.elements.push({ id: id++, type: 'text', x, y,
        w: MM_BACK(+m[3] || 200, dpi) || 40, h: MM_BACK(+m[2], dpi),
        fontSize: MM_BACK(+m[2], dpi), rotation: ROT_BACK[m[1]] ?? 0, text: unfd(fd) });
    } else if ((m = /\^BY(\d+)\^(BC|B3|BE)(\w),(?:N,)?(\d+)/.exec(body))) {
      const symbology = { BC: 'code128', B3: 'code39', BE: 'ean13' }[m[2]];
      const h = MM_BACK(+m[4], dpi);
      label.elements.push({ id: id++, type: 'barcode', symbology, x, y,
        w: MM_BACK(+m[1] * 60, dpi), h, moduleWidth: MM_BACK(+m[1], dpi),
        rotation: ROT_BACK[m[3]] ?? 0, text: unfd(fd), hri: false });
    } else if ((m = /\^BQ(\w),2,(\d+)/.exec(body))) {
      const side = MM_BACK(+m[2] * 25, dpi);
      label.elements.push({ id: id++, type: 'qr', symbology: 'qrcode', x, y,
        w: side, h: side, rotation: ROT_BACK[m[1]] ?? 0,
        text: unfd(fd || '').replace(/^LA,/, '') });
    } else if ((m = /\^BX(\w),(\d+),/.exec(body))) {
      const side = MM_BACK(+m[2] * 20, dpi);
      label.elements.push({ id: id++, type: 'qr', symbology: 'datamatrix', x, y,
        w: side, h: side, rotation: ROT_BACK[m[1]] ?? 0, text: unfd(fd) });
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
