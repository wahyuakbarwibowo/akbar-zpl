import assert from 'node:assert/strict';
import { toZpl, fromZpl, MM } from './zpl.js';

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

console.log('ok\n---\n' + zpl);
