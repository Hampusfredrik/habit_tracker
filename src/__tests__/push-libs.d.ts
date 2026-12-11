// Test-only reference implementations (no bundled types).
declare module 'http_ece' {
  export function decrypt(buffer: Buffer, params: Record<string, unknown>): Buffer;
}
declare module 'web-push' {
  export function getVapidHeaders(audience: string, subject: string, publicKey: string, privateKey: string, contentEncoding: string, expiration?: number): { Authorization: string };
}
