import assert from 'node:assert/strict';
import { toZpl, fromZpl, MM, module2d, toGf, parseCsv, serialAt, toZplBatch } from './zpl.js';

assert.equal(MM(25.4, 203), 203);
assert.equal(MM(25.4, 300), 300);

const zpl = toZpl(
  {
    w: 50,
    h: 25,
    elements: [
      { type: 'text', x: 2, y: 2, fontSize: 4, text: 'ACME ^ Corp' },
      { type: 'barcode', symbology: 'code128', x: 2, y: 8, w: 40, h: 10, text: '12345', hri: true },
      { type: 'qr', symbology: 'qrcode', x: 30, y: 8, w: 12, h: 12, text: 'https://x.test' },
      { type: 'box', x: 0, y: 0, w: 50, h: 25, stroke: 0.4 },
    ],
  },
  { dpi: 203, copies: 3 }
);

assert.match(zpl, /^\^XA\n\^PW400\n\^LL200\n/);
assert.match(zpl, /\^XZ$/);
assert.match(zpl, /\^PQ3/);
// ^ inside text must be hex-escaped, not emitted raw as a command
assert.match(zpl, /\^FDACME \\5E Corp\^FS/);
assert.equal(zpl.split('\n').filter((l) => l.startsWith('^FO')).length, 4);
// hri:true must reach the printer as interpretation-line Y
assert.match(zpl, /\^BC\w,\d+,Y,N,N/);
assert.match(zpl, /\^BQ/);
assert.match(zpl, /\^GB400,200,3\^FS/);

// import (fromZpl): position, size, rotation and text should round-trip
// for the commands our own generator emits.
const original = {
  w: 50, h: 25,
  elements: [
    { id: 1, type: 'text', x: 3, y: 3, w: 40, h: 5, fontSize: 4, rotation: 0, text: 'ACME Corp' },
    { id: 2, type: 'box', x: 0, y: 0, w: 50, h: 25, stroke: 0.3, rotation: 0 },
    { id: 3, type: 'qr', symbology: 'qrcode', x: 3, y: 2, w: 20, h: 20, rotation: 0, text: 'hello' },
  ],
};
const roundtrip = fromZpl(toZpl(original, { dpi: 203 }), { dpi: 203 });
assert.equal(roundtrip.w, 50);
assert.equal(roundtrip.h, 25);
assert.equal(roundtrip.elements[0].text, 'ACME Corp');
assert.equal(roundtrip.elements[0].x, 3);
assert.equal(roundtrip.elements[1].type, 'box');
assert.ok(Math.abs(roundtrip.elements[1].w - 50) < 1);
assert.equal(roundtrip.elements[2].symbology, 'qrcode');
assert.equal(roundtrip.elements[2].text, 'hello');
assert.ok(Math.abs(roundtrip.elements[2].w - 20) < 3);

// import ZPL from another tool: ^FT positioning, standalone ^BY, HRI flag,
// ~SD darkness, ^PQ copies
const foreign = fromZpl(`~SD20
^XA
^PW406^LL203
^BY3
^FT30,120^BCN,80,Y,N,N^FD9876^FS
^FT20,60^A0N,40,40^FDHello^FS
^PQ4,0,1,Y
^XZ`, { dpi: 203 });
assert.equal(foreign.darkness, 20);
assert.equal(foreign.copies, 4);
const [bc, txt] = foreign.elements;
assert.equal(bc.type, 'barcode');
assert.equal(bc.hri, true);
assert.ok(Math.abs(bc.moduleWidth - 0.4) < 0.05); // ^BY3 @ 203dpi
assert.ok(Math.abs(bc.y - 5) < 0.2); // ^FT anchors bottom: 120dots - 80dots height
assert.equal(txt.text, 'Hello');
assert.ok(Math.abs(txt.y - 2.5) < 0.2);

// 2D module size follows the real symbol size and never overflows the box
const qr = { type: 'qr', symbology: 'qrcode', x: 0, y: 0, w: 15, h: 15, text: 'x' };
assert.equal(module2d(qr, { dpi: 203, modules: () => 21 }), 5);
assert.equal(module2d(qr, { dpi: 203, modules: () => 57 }), 2);
const opt57 = { dpi: 203, modules: () => 57 };
const again = fromZpl(toZpl({ w: 50, h: 25, elements: [qr] }, opt57), opt57);
assert.equal(module2d(again.elements[0], opt57), 2);

// ^GF: 9 px wide -> 2 bytes per row, black = 1
const px = (v) => [v, v, v, 255];
assert.equal(toGf({ width: 9, height: 1, data: [0, 255, 0, 255, 255, 255, 255, 255, 0].flatMap(px) }),
  '^GFA,2,2,2,A080');

// import reports what it drops, and stays quiet for our own output
assert.deepEqual(roundtrip.warnings, []);
const lossy = fromZpl('^XA^PR4^LH10,0^FO1,1^GFA,1,1,1,FF^FS^FO1,1^FDplain^FS^XZ').warnings.join('|');
for (const w of ['^PR', '^LH', '^GF', 'plain']) assert.ok(lossy.includes(w), w);
assert.equal(fromZpl('^XA^FO1,1^BCN,80,Y,N,N^FD>:AB>51234^FS^XZ').elements[0].text, 'AB1234');
assert.equal(fromZpl('^XA^FO1,1^A0N,30,0^FH^FDa_5Eb^FS^XZ').elements[0].text, 'a^b');

// data the symbology rejects stops the job, 1D included
assert.throws(() => toZplBatch(
  { w: 50, h: 25, elements: [{ type: 'barcode', symbology: 'ean13', x: 0, y: 0, w: 40, h: 10, text: 'ABC' }] },
  null, { modules: () => { throw new Error('bad digit'); } }), /Label ke-1: bad digit/);

// CSV and serial numbers
assert.deepEqual(parseCsv('\uFEFFsku;nama\r\n001;"Kopi; ""A"""\r\n\r\n002;Teh\r\n'),
  [{ sku: '001', nama: 'Kopi; "A"' }, { sku: '002', nama: 'Teh' }]);
assert.equal(serialAt('SN-0099', 1), 'SN-0100');
assert.throws(() => serialAt('ABC', 1));
const tpl = { w: 50, h: 25, serial: '009', elements: [{ type: 'text', x: 1, y: 1, text: '{{sku}} {{no}}' }] };
const merged = toZplBatch(tpl, [{ sku: 'A^' }, { sku: 'B' }], { copies: 2 });
assert.equal(merged.total, 4);
assert.match(merged.zpl, /FDA\\5E 009\^FS\n\^PQ2[\s\S]*FDB 010\^FS/);
assert.throws(() => toZplBatch(tpl, null), /sku/);
const run = toZplBatch({ ...tpl, elements: [{ type: 'text', x: 1, y: 1, text: '{{no}}' }] }, null, { copies: 3 });
assert.equal(run.zpl.match(/\^XA/g).length, 3);
assert.doesNotMatch(run.zpl, /\^PQ/);

console.log('ok\n---\n' + zpl);
