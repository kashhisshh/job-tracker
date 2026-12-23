#!/usr/bin/env node
/**
 * Exercises the Google ID token check without touching Google.
 *
 *   npx tsx scripts/test-google-idtoken.mjs
 *
 * Signs tokens with a throwaway RSA key and hands the verifier a local key set
 * in place of Google's. The good token is accepted; a wrong nonce, audience or
 * issuer, an expired token, an unverified address and an edited payload are all
 * refused.
 */
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { verifyIdToken } from '../src/lib/google';
import { isDemoEmail } from '../src/lib/demo';

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const NONCE = 'nonce-abc-123';
const { privateKey, publicKey } = await generateKeyPair('RS256');
const publicJwk = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
const keys = createLocalJWKSet({ keys: [publicJwk] });

async function token(claims = {}, options = {}) {
  const now = Math.floor(Date.now() / 1000);
  const jwt = new SignJWT({
    email: 'person@example.com',
    email_verified: true,
    name: 'Test Person',
    nonce: NONCE,
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(options.issuer ?? 'https://accounts.google.com')
    .setAudience(options.audience ?? CLIENT_ID)
    .setSubject(claims.sub ?? '110000000000000000001')
    .setIssuedAt(claims.iat ?? now - 10)
    .setExpirationTime(claims.exp ?? now + 600);
  return jwt.sign(privateKey);
}

const cases = [
  ['valid token', await token(), true],
  ['wrong nonce', await token({ nonce: 'some-other-nonce' }), false],
  ['missing nonce', await token({ nonce: undefined }), false],
  ['wrong audience', await token({}, { audience: 'someone-else.apps.googleusercontent.com' }), false],
  ['wrong issuer', await token({}, { issuer: 'https://evil.example.com' }), false],
  ['expired', await token({ exp: Math.floor(Date.now() / 1000) - 600 }), false],
  ['unverified email', await token({ email_verified: false }), false],
  ['no email', await token({ email: undefined }), false],
];

let failures = 0;
for (const [label, jwt, shouldPass] of cases) {
  const result = await verifyIdToken(jwt, { clientId: CLIENT_ID, nonce: NONCE, keys });
  const passed = Boolean(result) === shouldPass;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${label}${shouldPass ? '' : ' (refused)'}`);
  if (!passed) failures += 1;
}

// A token whose payload was edited after signing must not verify.
const [header, , signature] = (await token()).split('.');
const edited = JSON.stringify({
  iss: 'https://accounts.google.com',
  aud: CLIENT_ID,
  sub: 'attacker',
  email: 'attacker@example.com',
  email_verified: true,
  nonce: NONCE,
  iat: Math.floor(Date.now() / 1000),
  exp: Math.floor(Date.now() / 1000) + 600,
});
const tampered = `${header}.${Buffer.from(edited).toString('base64url')}.${signature}`;
const tamperedResult = await verifyIdToken(tampered, { clientId: CLIENT_ID, nonce: NONCE, keys });
console.log(`${tamperedResult ? 'FAIL' : 'PASS'}  edited payload (refused)`);
if (tamperedResult) failures += 1;

// The demo account must never be reachable through Google.
const demoCases = [
  ['demo@jobtracker.local is a demo address', isDemoEmail('demo@jobtracker.local'), true],
  ['a normal address is not', isDemoEmail('person@example.com'), false],
];
for (const [label, actual, expected] of demoCases) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${label}`);
  if (!passed) failures += 1;
}

console.log(failures === 0 ? '\nall cases passed' : `\n${failures} case(s) failed`);
process.exitCode = failures === 0 ? 0 : 1;
