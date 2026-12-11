// @vitest-environment node
// Checks our Web Crypto push code against independent implementations:
// `http_ece` (aes128gcm decryption, RFC 8188/8291) and `web-push` (VAPID JWT).
import { describe, expect, it } from 'vitest';
import { createECDH, createPublicKey, randomBytes, verify } from 'node:crypto';
import * as ece from 'http_ece';
import { getVapidHeaders } from 'web-push';
import { b64url, encryptPayload, generateVapidKeys, sendPush, unb64url, vapidJwt } from '../../supabase/functions/habit_push/webpush';

function browserSubscription() {
  const ua = createECDH('prime256v1');
  ua.generateKeys();
  const auth = randomBytes(16);
  return { ua, auth, sub: { endpoint: 'https://push.example.test/send/abc', p256dh: b64url(ua.getPublicKey()), auth: b64url(auth) } };
}

describe('web push encryption (RFC 8291)', () => {
  it('can be decrypted by http_ece as the browser would', async () => {
    const { ua, auth, sub } = browserSubscription();
    const msg = JSON.stringify({ title: 'Medicin', body: 'Inte avbockad än idag', tag: 'x' });
    const body = await encryptPayload(sub, new TextEncoder().encode(msg));
    const out = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ua, authSecret: b64url(auth) });
    expect(out.toString('utf8')).toBe(msg);
  });

  it('writes the header: 16-byte salt, rs 4096, 65-byte sender key', async () => {
    const { sub } = browserSubscription();
    const body = await encryptPayload(sub, new TextEncoder().encode('hej'));
    expect(new DataView(body.buffer).getUint32(16)).toBe(4096);
    expect(body[20]).toBe(65);
    expect(body[21]).toBe(4); // uncompressed point
    // header 86 + plaintext 3 + delimiter 1 + GCM tag 16
    expect(body.length).toBe(86 + 3 + 1 + 16);
  });

  it('fails to decrypt with the wrong auth secret', async () => {
    const { ua, sub } = browserSubscription();
    const body = await encryptPayload(sub, new TextEncoder().encode('hej'));
    expect(() => ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ua, authSecret: b64url(randomBytes(16)) })).toThrow();
  });
});

describe('VAPID (RFC 8292)', () => {
  const subject = 'https://hampusfredrik.github.io/habit_tracker/';

  it('signs a JWT that verifies with the public key, with the same header and claims as web-push', async () => {
    const keys = await generateVapidKeys();
    expect(unb64url(keys.publicKey).length).toBe(65);
    const endpoint = 'https://web.push.apple.com/QGuQyavXutnMH';
    const now = Math.floor(Date.now() / 1000);
    const jwt = await vapidJwt(keys, endpoint, subject, now);
    const [h, c, s] = jwt.split('.');

    const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: keys.privateJwk.x!, y: keys.privateJwk.y! }, format: 'jwk' });
    expect(verify('sha256', Buffer.from(`${h}.${c}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(unb64url(s)))).toBe(true);

    // web-push builds its JWT from the same inputs; header and claims must match ours.
    const ref = getVapidHeaders('https://web.push.apple.com', subject, keys.publicKey, keys.privateJwk.d!, 'aes128gcm', now + 12 * 3600);
    const refJwt = /^vapid t=([^,]+), k=(.+)$/.exec(ref.Authorization)!;
    expect(refJwt[2]).toBe(keys.publicKey);
    const [rh, rc] = refJwt[1].split('.');
    const dec = (x: string) => JSON.parse(Buffer.from(x, 'base64url').toString());
    expect(dec(h)).toEqual(dec(rh));
    expect(dec(c)).toEqual(dec(rc));
  });

  it('sends with the headers the push service expects, and reports gone subscriptions', async () => {
    const keys = await generateVapidKeys();
    const { ua, auth, sub } = browserSubscription();
    let seen: { url: string; init: RequestInit } | null = null;
    const fakeFetch = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(null, { status: 410 });
    }) as unknown as typeof fetch;
    const r = await sendPush(sub, { title: 'A' }, keys, subject, { ttl: 600, topic: 'abc123' }, fakeFetch);
    expect(r).toEqual({ status: 410, gone: true });
    const headers = seen!.init.headers as Record<string, string>;
    expect(seen!.url).toBe(sub.endpoint);
    expect(headers['Content-Encoding']).toBe('aes128gcm');
    expect(headers.TTL).toBe('600');
    expect(headers.Topic).toBe('abc123');
    expect(headers.Authorization).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${keys.publicKey}$`));
    const out = ece.decrypt(Buffer.from(seen!.init.body as Uint8Array), { version: 'aes128gcm', privateKey: ua, authSecret: b64url(auth) });
    expect(JSON.parse(out.toString())).toEqual({ title: 'A' });
  });
});
