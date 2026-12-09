import assert from 'node:assert/strict';
import { checkReleaseBackend } from '../scripts/check-release-config.mjs';
for (const value of [undefined, '', 'invalid', 'http://backend.example.test', 'https://localhost', 'https://127.0.0.1', 'https://[::1]', 'https://user:password@backend.example.test', 'https://backend.example.test/api', 'https://backend.example.test/?key=secret', 'https://backend.example.test/#fragment']) {
  assert.throws(() => checkReleaseBackend(value), undefined, String(value));
}
assert.equal(checkReleaseBackend(' https://backend.example.test/ '), 'https://backend.example.test');
assert.throws(() => checkReleaseBackend('https://127.0.0.2'));
console.log('PASS: installer builds require an explicit non-local HTTPS origin without credentials or URL parameters');
