/**
 * Hashing toolkit for sign-in and the admin lock.
 *
 * PBKDF2-HMAC-SHA256 runs on WebCrypto when the page is a secure context and
 * on the pure-JS implementation below otherwise, so sign-in works everywhere.
 * Both produce exactly the bytes Node's crypto.pbkdf2Sync does; checked in
 * the first version of this project.
 */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const IV = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

const W = new Uint32Array(64);
const encoder = new TextEncoder();

/** One SHA-256 compression. `block` is 16 big-endian words; `state` is updated in place. */
function compress(state, block) {
  for (let i = 0; i < 16; i++) W[i] = block[i];
  for (let i = 16; i < 64; i++) {
    const x = W[i - 15];
    const y = W[i - 2];
    const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
    const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
    W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
  }

  let a = state[0] | 0;
  let b = state[1] | 0;
  let c = state[2] | 0;
  let d = state[3] | 0;
  let e = state[4] | 0;
  let f = state[5] | 0;
  let g = state[6] | 0;
  let h = state[7] | 0;

  for (let i = 0; i < 64; i++) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const ch = (e & f) ^ (~e & g);
    const t1 = (h + S1 + ch + K[i] + W[i]) | 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (S0 + maj) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }

  state[0] = (state[0] + a) | 0;
  state[1] = (state[1] + b) | 0;
  state[2] = (state[2] + c) | 0;
  state[3] = (state[3] + d) | 0;
  state[4] = (state[4] + e) | 0;
  state[5] = (state[5] + f) | 0;
  state[6] = (state[6] + g) | 0;
  state[7] = (state[7] + h) | 0;
}

/** Hash `data` starting from `start`, as if `prefixLength` bytes were already absorbed. */
function hashFrom(start, data, prefixLength) {
  const state = start.slice();
  const total = ((data.length + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(total);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bits = (prefixLength + data.length) * 8;
  view.setUint32(total - 8, Math.floor(bits / 0x100000000));
  view.setUint32(total - 4, bits >>> 0);

  const block = new Uint32Array(16);
  for (let offset = 0; offset < total; offset += 64) {
    for (let i = 0; i < 16; i++) block[i] = view.getUint32(offset + i * 4);
    compress(state, block);
  }
  return state;
}

function wordsToBytes(words) {
  const out = new Uint8Array(words.length * 4);
  const view = new DataView(out.buffer);
  for (let i = 0; i < words.length; i++) view.setUint32(i * 4, words[i]);
  return out;
}

export function sha256Bytes(data) {
  return wordsToBytes(hashFrom(IV, data, 0));
}

export function sha256Hex(text) {
  let hex = "";
  for (const byte of sha256Bytes(encoder.encode(text))) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

/** PBKDF2-HMAC-SHA256, 32-byte output, in plain JavaScript. */
export function pbkdf2Sha256Js(password, salt, iterations) {
  let key = encoder.encode(password);
  if (key.length > 64) key = sha256Bytes(key);

  // HMAC pads, absorbed once so every iteration costs two compressions.
  const ipad = new Uint32Array(16);
  const opad = new Uint32Array(16);
  for (let i = 0; i < 16; i++) {
    let word = 0;
    for (let j = 0; j < 4; j++) word = (word << 8) | (key[i * 4 + j] || 0);
    ipad[i] = word ^ 0x36363636;
    opad[i] = word ^ 0x5c5c5c5c;
  }
  const inner = IV.slice();
  compress(inner, ipad);
  const outer = IV.slice();
  compress(outer, opad);

  // U1 = HMAC(password, salt || INT32_BE(1))
  const first = new Uint8Array(salt.length + 4);
  first.set(salt);
  first[salt.length + 3] = 1;
  const u = hashFrom(outer, wordsToBytes(hashFrom(inner, first, 64)), 64);
  const result = u.slice();

  // Each later round hashes a 32-byte digest: one padded block, length (64 + 32) × 8 bits.
  const block = new Uint32Array(16);
  block[8] = 0x80000000;
  block[15] = 768;
  const state = new Uint32Array(8);

  for (let round = 1; round < iterations; round++) {
    for (let j = 0; j < 8; j++) block[j] = u[j];
    state.set(inner);
    compress(state, block);
    for (let j = 0; j < 8; j++) block[j] = state[j];
    state.set(outer);
    compress(state, block);
    for (let j = 0; j < 8; j++) {
      u[j] = state[j];
      result[j] ^= state[j];
    }
  }
  return wordsToBytes(result);
}

/** PBKDF2-HMAC-SHA256, 32-byte output. WebCrypto when available, JS otherwise. */
export async function pbkdf2Sha256(password, salt, iterations) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (subtle) {
    try {
      const material = await subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
      const bits = await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, material, 256);
      return new Uint8Array(bits);
    } catch {
      /* fall through to the JS implementation */
    }
  }
  // Yield once so a spinner can paint before the synchronous work starts.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return pbkdf2Sha256Js(password, salt, iterations);
}

export function toBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function fromBase64(text) {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function randomBytes(length) {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

/** Length-checked comparison that does not exit early on the first difference. */
export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
