import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentLimit, documentMediaType } from './files';

test('uses bytes rather than the supplied file extension or media type', () => {
  assert.equal(documentMediaType(Buffer.from('%PDF-1.4\n')), 'application/pdf');
  assert.equal(documentMediaType(Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])), 'image/png');
  assert.equal(documentMediaType(Uint8Array.from([255, 216, 255, 1, 255, 217])), 'image/jpeg');
  assert.equal(documentMediaType(Buffer.from('<svg>not supported</svg>')), undefined);
  assert.equal(documentMediaType(Uint8Array.from([255, 216, 255, 1])), undefined);
  const oversized = Buffer.alloc(documentLimit + 1);
  oversized.write('%PDF-');
  assert.equal(documentMediaType(oversized), undefined);
});
