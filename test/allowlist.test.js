import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedUpdate, senderIdOf } from '../src/allowlist.js';

const ME = 123456789;
const OTHER = 987654321;

test('kunci mati (tanpa ALLOWED_USER_ID): semua update boleh', () => {
  assert.equal(isAllowedUpdate({ message: { from: { id: OTHER } } }, null), true);
  assert.equal(isAllowedUpdate({ message: { from: { id: OTHER } } }, undefined), true);
});

test('pesan dari pemilik boleh, dari orang lain ditolak', () => {
  assert.equal(isAllowedUpdate({ message: { from: { id: ME } } }, ME), true);
  assert.equal(isAllowedUpdate({ message: { from: { id: OTHER } } }, ME), false);
});

test('callback query dicek dari pengirim tombol, bukan chat', () => {
  assert.equal(isAllowedUpdate({ callback_query: { from: { id: ME } } }, ME), true);
  assert.equal(isAllowedUpdate({ callback_query: { from: { id: OTHER } } }, ME), false);
});

test('update tanpa pengirim ditolak kalau kunci aktif', () => {
  assert.equal(isAllowedUpdate({ channel_post: {} }, ME), false);
  assert.equal(senderIdOf({ channel_post: {} }), null);
});
