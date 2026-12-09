import { HttpService } from '@nestjs/axios';
import { BadGatewayException, BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AxiosError } from 'axios';
import { of, throwError } from 'rxjs';
import { GithubOAuthClient } from './github-oauth.client';

const SECRETS = ['the-client-secret', 'the-code', 'the-verifier', 'the-access-token'];

const config: Record<string, string> = {
	GITHUB_OAUTH_CLIENT_ID: 'the-client-id',
	GITHUB_OAUTH_CLIENT_SECRET: 'the-client-secret',
	GITHUB_OAUTH_REDIRECT_URI: 'http://localhost:3000/link-github/callback',
};

function response(status: number, data: unknown = {}) {
	return of({ status, data });
}

describe('GithubOAuthClient', () => {
	let client: GithubOAuthClient;
	let http: { post: jest.Mock; get: jest.Mock; delete: jest.Mock };
	let warn: jest.SpyInstance;

	function expectNoSecretLogged() {
		const logged = JSON.stringify(warn.mock.calls);
		for (const secret of SECRETS) expect(logged).not.toContain(secret);
	}

	beforeEach(async () => {
		http = { post: jest.fn(), get: jest.fn(), delete: jest.fn() };
		const module = await Test.createTestingModule({
			providers: [
				GithubOAuthClient,
				{ provide: HttpService, useValue: http },
				{ provide: ConfigService, useValue: { get: (key: string) => config[key] } },
			],
		}).compile();
		client = module.get(GithubOAuthClient);
		warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
	});

	afterEach(() => jest.restoreAllMocks());

	it('builds the authorize URL with PKCE and no scope', () => {
		const url = new URL(client.authorizeUrl('the-state', 'the-challenge'));

		expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
		expect(Object.fromEntries(url.searchParams)).toEqual({
			client_id: 'the-client-id',
			redirect_uri: 'http://localhost:3000/link-github/callback',
			state: 'the-state',
			code_challenge: 'the-challenge',
			code_challenge_method: 'S256',
			allow_signup: 'false',
			prompt: 'select_account',
		});
	});

	it('returns the access token from a successful exchange', async () => {
		http.post.mockReturnValue(response(200, { access_token: 'the-access-token' }));

		await expect(client.exchangeCodeForToken('the-code', 'the-verifier')).resolves.toBe('the-access-token');
		expect(http.post.mock.calls[0][1]).toMatchObject({ code: 'the-code', code_verifier: 'the-verifier' });
	});

	it('treats an error in a 200 response as a failure, with the expired-code message for bad_verification_code', async () => {
		http.post.mockReturnValue(response(200, { error: 'bad_verification_code', error_description: 'the-code is bad' }));

		const failure = client.exchangeCodeForToken('the-code', 'the-verifier');

		await expect(failure).rejects.toThrow(BadRequestException);
		await expect(failure).rejects.toThrow('The GitHub authorisation expired or was already used. Start linking again.');
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('bad_verification_code'));
		expectNoSecretLogged();
	});

	it('gives a generic message for other exchange errors', async () => {
		http.post.mockReturnValue(response(200, { error: 'incorrect_client_credentials' }));

		await expect(client.exchangeCodeForToken('the-code', 'the-verifier')).rejects.toThrow(BadGatewayException);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('incorrect_client_credentials'));
		expectNoSecretLogged();
	});

	it('logs only the error code when GitHub cannot be reached', async () => {
		const error = new AxiosError('socket hang up', 'ECONNRESET', {
			data: JSON.stringify({ client_secret: 'the-client-secret', code: 'the-code' }),
		} as never);
		http.post.mockReturnValue(throwError(() => error));

		await expect(client.exchangeCodeForToken('the-code', 'the-verifier')).rejects.toThrow(BadGatewayException);
		expect(warn).toHaveBeenCalledWith('GitHub token exchange failed: ECONNRESET');
		expectNoSecretLogged();
	});

	it('reads the numeric ID and login of the authenticated user', async () => {
		http.get.mockReturnValue(response(200, { id: 583231, login: 'octocat' }));

		await expect(client.getAuthenticatedUser('the-access-token')).resolves.toEqual({ id: '583231', login: 'octocat' });
	});

	it('fails the user lookup on a non-200 status without logging the token', async () => {
		http.get.mockReturnValue(response(401));

		await expect(client.getAuthenticatedUser('the-access-token')).rejects.toThrow(BadGatewayException);
		expectNoSecretLogged();
	});

	it('revokes the grant with basic auth and the token in the body', async () => {
		http.delete.mockReturnValue(response(204));

		await client.revokeGrant('the-access-token');

		const [url, options] = http.delete.mock.calls[0];
		expect(url).toBe('https://api.github.com/applications/the-client-id/grant');
		expect(options.auth).toEqual({ username: 'the-client-id', password: 'the-client-secret' });
		expect(options.data).toEqual({ access_token: 'the-access-token' });
		expect(warn).not.toHaveBeenCalled();
	});

	it.each([
		['an error status', () => response(500)],
		['a network error', () => throwError(() => new AxiosError('timeout', 'ETIMEDOUT'))],
	])('does not fail when revocation gets %s, and logs only the status or code', async (_, reply) => {
		http.delete.mockReturnValue(reply());

		await expect(client.revokeGrant('the-access-token')).resolves.toBeUndefined();
		expect(warn).toHaveBeenCalledTimes(1);
		expectNoSecretLogged();
	});
});
