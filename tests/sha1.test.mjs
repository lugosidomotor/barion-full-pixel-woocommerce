import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const jsPath = path.resolve(__dirname, '../assets/js/barion-full-pixel.js');
const src = fs.readFileSync(jsPath, 'utf8');

const match = src.match(/function sha1\(str\)\s*\{[\s\S]*?\n  \}/);
assert.ok(match, 'Could not locate sha1(str) function in barion-full-pixel.js');

const sha1 = new Function('str', `${match[0]}\nreturn sha1(str);`);

const vectors = [
  '',
  'abc',
  'test@example.com',
  'sample.steve@gmail.com',
  'árvíztűrő@tükörfúrógép.hu',
  'a'.repeat(55),
  'a'.repeat(56),
  'a'.repeat(63),
  'a'.repeat(64),
  'a'.repeat(128),
];

for (const input of vectors) {
  const actual = sha1(input);
  const expected = crypto.createHash('sha1').update(input, 'utf8').digest('hex');
  assert.equal(actual, expected, `SHA-1 mismatch for input "${input}"`);
}

console.log(`PASS: All ${vectors.length} SHA-1 test vectors matched Node crypto.`);
