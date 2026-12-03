import { HttpService } from '@nestjs/axios';
import { BadGatewayException, BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AxiosError, AxiosResponse } from 'axios';
import { firstValueFrom, Observable } from 'rxjs';

const GITHUB_FAILED_MESSAGE =
	'GitHub could not confirm your account. Try linking again; if it keeps failing, contact APICURON support.';
const CODE_EXPIRED_MESSAGE = 'The GitHub authorisation expired or was already used. Start linking again.';

/**
 * The GitHub OAuth App calls used to verify which GitHub account a user owns.
 * Secrets, tokens and codes are never logged: failures log only the HTTP status and GitHub's error code.
 */
@Injectable()
export class GithubOAuthClient {
	private readonly logger = new Logger(GithubOAuthClient.name);
	private readonly clientId: string;
	private readonly clientSecret: string;
	private readonly redirectUri: string;

	constructor(
		private readonly http: HttpService,
		config: ConfigService,
	) {
		this.clientId = config.get<string>('GITHUB_OAUTH_CLIENT_ID') ?? '';
		this.clientSecret = config.get<string>('GITHUB_OAUTH_CLIENT_SECRET') ?? '';
		this.redirectUri = config.get<string>('GITHUB_OAUTH_REDIRECT_URI') ?? '';
	}

	isConfigured(): boolean {
		return !!(this.clientId && this.clientSecret && this.redirectUri);
	}

	/** The GitHub page where the user approves the link. No scope: only the account's identity is needed. */
	authorizeUrl(state: string, codeChallenge: string): string {
		const params = new URLSearchParams({
			client_id: this.clientId,
			redirect_uri: this.redirectUri,
			state,
			code_challenge: codeChallenge,
			code_challenge_method: 'S256',
			allow_signup: 'false',
			prompt: 'select_account',
		});
		return `https://github.com/login/oauth/authorize?${params}`;
	}

	async exchangeCodeForToken(code: string, codeVerifier: string): Promise<string> {
		const response = await this.send(
			'token exchange',
			this.http.post(
				'https://github.com/login/oauth/access_token',
				{
					client_id: this.clientId,
					client_secret: this.clientSecret,
					code,
					redirect_uri: this.redirectUri,
					code_verifier: codeVerifier,
				},
				{ headers: { Accept: 'application/json' }, validateStatus: () => true },
			),
		);

		// GitHub reports errors in the body, often with status 200
		const error = response.data?.error;
		if (error || !response.data?.access_token) {
			this.logger.warn(`GitHub token exchange failed with status ${response.status}, error ${error ?? 'none'}`);
			throw error === 'bad_verification_code'
				? new BadRequestException(CODE_EXPIRED_MESSAGE)
				: new BadGatewayException(GITHUB_FAILED_MESSAGE);
		}
		return response.data.access_token;
	}

	async getAuthenticatedUser(accessToken: string): Promise<{ id: string; login: string }> {
		const response = await this.send(
			'user lookup',
			this.http.get('https://api.github.com/user', {
				headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${accessToken}` },
				validateStatus: () => true,
			}),
		);
		if (response.status !== 200) {
			this.logger.warn(`GitHub user lookup failed with status ${response.status}`);
			throw new BadGatewayException(GITHUB_FAILED_MESSAGE);
		}
		return { id: String(response.data.id), login: response.data.login };
	}

	/** Removes the app's authorisation, so the token can't be used again. Never fails the link. */
	async revokeGrant(accessToken: string): Promise<void> {
		try {
			const response = await this.send(
				'grant revocation',
				this.http.delete(`https://api.github.com/applications/${this.clientId}/grant`, {
					auth: { username: this.clientId, password: this.clientSecret },
					headers: { Accept: 'application/vnd.github+json' },
					data: { access_token: accessToken },
					validateStatus: () => true,
				}),
			);
			if (response.status !== 204) {
				this.logger.warn(`Revoking the GitHub grant failed with status ${response.status}`);
			}
		} catch {
			// send() already logged the failure
		}
	}

	/** Network failures are logged by their code only: the axios error holds the request, secrets included. */
	private async send(action: string, request: Observable<AxiosResponse>): Promise<AxiosResponse> {
		try {
			return await firstValueFrom(request);
		} catch (error) {
			this.logger.warn(`GitHub ${action} failed: ${(error as AxiosError)?.code ?? 'no response'}`);
			throw new BadGatewayException(GITHUB_FAILED_MESSAGE);
		}
	}
}
