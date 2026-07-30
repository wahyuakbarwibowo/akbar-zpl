import assert from 'node:assert/strict';
import { toZpl, MM } from './zpl.js';

assert.equal(MM(25.4, 203), 203);
assert.equal(MM(25.4, 300), 300);

const zpl = toZpl(
  {
    w: 50,
    h: 25,
    elements: [
      { type: 'text', x: 2, y: 2, fontSize: 4, text: 'ACME ^ Corp' },
      { type: 'barcode', symbology: 'code128', x: 2, y: 8, w: 40, h: 10, text: '12345' },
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
assert.match(zpl, /\^BC/);
assert.match(zpl, /\^BQ/);
assert.match(zpl, /\^GB400,200,3\^FS/);

console.log('ok\n---\n' + zpl);
