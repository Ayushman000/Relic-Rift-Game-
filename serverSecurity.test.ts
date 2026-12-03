import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildContentSecurityPolicy,
  createBoundedRateLimiter,
  extractBearerToken,
  isAllowedOrigin,
  isPlainObject,
  verifyFirebaseIdToken,
} from './serverSecurity';

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function signTestJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKeyPem: string
): string {
  const h = toBase64Url(JSON.stringify(header));
  const p = toBase64Url(JSON.stringify(payload));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${h}.${p}`);
  signer.end();
  const sig = signer.sign(privateKeyPem);
  return `${h}.${p}.${toBase64Url(sig)}`;
}

test('verifyFirebaseIdToken accepts a valid RS256 token and rejects forged, expired, or wrong-audience tokens', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const otherKeys = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const projectId = 'gen-lang-client-0925270257';
  const nowSec = 1_750_000_000;
  const certs = { testKid1: publicKey };

  const validToken = signTestJwt(
    { alg: 'RS256', kid: 'testKid1', typ: 'JWT' },
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user_abc123',
      iat: nowSec - 30,
      auth_time: nowSec - 60,
      exp: nowSec + 3600,
      email_verified: true,
    },
    privateKey
  );

  const verified = await verifyFirebaseIdToken(validToken, projectId, {
    nowSec,
    getCerts: async () => certs,
  });
  assert.equal(verified.uid, 'user_abc123');
  assert.equal(verified.emailVerified, true);

  // Forged signature with a different private key
  const forgedToken = signTestJwt(
    { alg: 'RS256', kid: 'testKid1', typ: 'JWT' },
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user_abc123',
      iat: nowSec - 30,
      exp: nowSec + 3600,
    },
    otherKeys.privateKey
  );
  await assert.rejects(
    verifyFirebaseIdToken(forgedToken, projectId, { nowSec, getCerts: async () => certs }),
    /Invalid token signature/
  );

  // Expired token
  const expiredToken = signTestJwt(
    { alg: 'RS256', kid: 'testKid1', typ: 'JWT' },
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user_abc123',
      iat: nowSec - 7200,
      exp: nowSec - 10,
    },
    privateKey
  );
  await assert.rejects(
    verifyFirebaseIdToken(expiredToken, projectId, { nowSec, getCerts: async () => certs }),
    /expired/i
  );

  // Wrong audience
  const wrongAud = signTestJwt(
    { alg: 'RS256', kid: 'testKid1', typ: 'JWT' },
    {
      aud: 'different-project',
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user_abc123',
      iat: nowSec - 30,
      exp: nowSec + 3600,
    },
    privateKey
  );
  await assert.rejects(
    verifyFirebaseIdToken(wrongAud, projectId, { nowSec, getCerts: async () => certs }),
    /audience/i
  );

  // alg: none attack
  const algNone = `${toBase64Url(JSON.stringify({ alg: 'none', kid: 'testKid1' }))}.${toBase64Url(
    JSON.stringify({ aud: projectId, iss: `https://securetoken.google.com/${projectId}`, sub: 'x', iat: nowSec, exp: nowSec + 60 })
  )}.sig`;
  await assert.rejects(
    verifyFirebaseIdToken(algNone, projectId, { nowSec, getCerts: async () => certs }),
    /algorithm/i
  );
});

test('extractBearerToken parses valid Bearer JWTs and rejects malformed headers', () => {
  assert.equal(extractBearerToken('Bearer aaa.bbb.ccc'), 'aaa.bbb.ccc');
  assert.equal(extractBearerToken(undefined), null);
  assert.equal(extractBearerToken('Basic abc123'), null);
  assert.equal(extractBearerToken('Bearer not-a-jwt'), null);
});

test('isAllowedOrigin allows configured APP_URL and same-host origins while blocking external domains', () => {
  assert.equal(isAllowedOrigin(undefined, 'example.com', 'https://app.example.com', true), true);
  assert.equal(
    isAllowedOrigin('https://app.example.com', 'example.com', 'https://app.example.com', true),
    true
  );
  assert.equal(
    isAllowedOrigin('https://example.com', 'example.com', undefined, true),
    true
  );
  assert.equal(
    isAllowedOrigin('https://attacker.example', 'example.com', 'https://app.example.com', true),
    false
  );
  assert.equal(
    isAllowedOrigin('http://localhost:3000', 'localhost:3000', undefined, false),
    true
  );
  assert.equal(
    isAllowedOrigin('http://localhost:3000', 'app.example.com', 'https://app.example.com', true),
    false
  );
});

test('isPlainObject rejects null, arrays, and primitives', () => {
  assert.equal(isPlainObject({ a: 1 }), true);
  assert.equal(isPlainObject(null), false);
  assert.equal(isPlainObject([]), false);
  assert.equal(isPlainObject('hello'), false);
  assert.equal(isPlainObject(42), false);
});

test('createBoundedRateLimiter enforces per-minute caps, window resets, and bounded map size', () => {
  const limiter = createBoundedRateLimiter(3);
  const t0 = 1_000_000;
  assert.equal(limiter.allow('uid:a', 2, t0), true);
  assert.equal(limiter.allow('uid:a', 2, t0 + 100), true);
  assert.equal(limiter.allow('uid:a', 2, t0 + 200), false);
  assert.equal(limiter.allow('uid:a', 2, t0 + 61_000), true);

  limiter.allow('uid:b', 5, t0 + 61_000);
  limiter.allow('uid:c', 5, t0 + 61_000);
  limiter.allow('uid:d', 5, t0 + 61_000);
  assert.ok(limiter.size() <= 3);
});

test('buildContentSecurityPolicy sets strict frame-ancestors and object-src none', () => {
  const prodCsp = buildContentSecurityPolicy(true);
  assert.ok(prodCsp.includes("default-src 'self'"));
  assert.ok(prodCsp.includes("object-src 'none'"));
  assert.ok(prodCsp.includes('frame-ancestors'));
  assert.ok(!prodCsp.includes("'unsafe-eval'"));
});
