import { createHash, randomBytes } from 'crypto';

/** 32 random bytes in base64url: used for OAuth state values and PKCE code verifiers. */
export function randomUrlSafeToken(): string {
	return randomBytes(32).toString('base64url');
}

/** PKCE S256 code challenge: base64url(SHA-256(code_verifier)). */
export function pkceCodeChallenge(codeVerifier: string): string {
	return createHash('sha256').update(codeVerifier).digest('base64url');
}
