// Web Push with Web Crypto only, so it runs in Supabase Edge Functions (Deno)
// and in the tests (Node). No third-party library.
//
// - Message encryption: RFC 8291 "Message Encryption for Web Push", using the
//   aes128gcm content coding from RFC 8188.
// - Sender identity: RFC 8292 "VAPID", an ES256-signed JWT sent as
//   `Authorization: vapid t=<jwt>, k=<public key>`.
// The tests check the output against independent implementations
// (the `http_ece` and `web-push` npm packages).

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string; // base64url, the browser's P-256 public key (65 bytes, uncompressed)
  auth: string; // base64url, 16-byte auth secret
}

export interface VapidKeys {
  publicKey: string; // base64url, 65-byte uncompressed P-256 point (the applicationServerKey)
  privateJwk: JsonWebKey; // ECDSA P-256 private key
}

const enc = new TextEncoder();

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data as BufferSource));
}

/** A new VAPID key pair. */
export async function generateVapidKeys(): Promise<VapidKeys> {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  return { publicKey: b64url(raw), privateJwk: await crypto.subtle.exportKey('jwk', kp.privateKey) };
}

/** RFC 8292: the VAPID JWT for one push service (aud = the endpoint's origin). */
export async function vapidJwt(keys: VapidKeys, endpoint: string, subject: string, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  const header = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  // exp at most 24 h ahead (RFC 8292 §2); 12 h is the common choice.
  const claims = b64url(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: nowSec + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  // Web Crypto gives the raw r||s signature, which is what JWS ES256 uses.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`)));
  return `${header}.${claims}.${b64url(sig)}`;
}

/** RFC 8291: encrypt one message for one subscription (a single aes128gcm record). */
export async function encryptPayload(
  sub: Pick<PushSubscriptionKeys, 'p256dh' | 'auth'>,
  plaintext: Uint8Array,
  // For tests only: a fixed sender key pair and salt.
  fixed?: { asKeys: CryptoKeyPair; salt: Uint8Array },
): Promise<Uint8Array> {
  const uaPublic = unb64url(sub.p256dh);
  const authSecret = unb64url(sub.auth);
  const asKeys = fixed?.asKeys ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asKeys.privateKey, 256));

  // RFC 8291 §3.3–3.4
  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])));
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  // RFC 8188 §2.2–2.3
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, enc.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16);
  const nonce = (await hmac(prk, enc.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12);

  // One record: plaintext, then the 0x02 delimiter for the last record.
  const key = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key, concat(plaintext, new Uint8Array([2])) as BufferSource));

  // Header: salt (16) | record size (uint32) | key id length (1) | key id = sender public key (65)
  const rs = 4096;
  const header = concat(salt, new Uint8Array([(rs >>> 24) & 255, (rs >>> 16) & 255, (rs >>> 8) & 255, rs & 255]), new Uint8Array([asPublic.length]), asPublic);
  return concat(header, cipher);
}

export interface SendResult {
  status: number;
  /** The subscription no longer exists and should be deleted (404 / 410, RFC 8030 §7.3). */
  gone: boolean;
}

/** Send one push message. */
export async function sendPush(
  sub: PushSubscriptionKeys,
  payload: unknown,
  keys: VapidKeys,
  subject: string,
  opts: { ttl?: number; topic?: string } = {},
  fetchFn: typeof fetch = fetch,
): Promise<SendResult> {
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(payload)));
  const jwt = await vapidJwt(keys, sub.endpoint, subject);
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'Content-Encoding': 'aes128gcm',
    TTL: String(opts.ttl ?? 3600),
    Urgency: 'normal',
    Authorization: `vapid t=${jwt}, k=${keys.publicKey}`,
  };
  // RFC 8030 §5.4: a newer message with the same topic replaces an undelivered one.
  if (opts.topic) headers.Topic = opts.topic;
  const res = await fetchFn(sub.endpoint, { method: 'POST', headers, body: body as BodyInit });
  return { status: res.status, gone: res.status === 404 || res.status === 410 };
}
