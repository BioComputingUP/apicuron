import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { UserOrcidIdentifiedEvent } from '../auth/users/events/orcid-identified.event';
import { ContributorIdentifierType } from '../core/enums';
import { GithubAccountSource, GithubAccountStatus } from '../core/schemas/components/github-account.schema';
import { Report, ReportDocument } from '../core/schemas/reports.schema';
import { User, UserDocument } from '../core/schemas/user.schema';
import { PendingReportsService } from '../pending_reports/services/pending-reports.service';
import { pkceCodeChallenge, randomUrlSafeToken } from '../util/pkce.helper';
import {
	GithubLinkRequest,
	GithubLinkRequestDocument,
	LINK_REQUEST_LIFETIME_SECONDS,
} from './github-link-request.schema';
import { GithubOAuthClient } from './github-oauth.client';

const LINK_REQUEST_INVALID_MESSAGE =
	'This GitHub linking request has expired or was already used. Start linking again from your profile.';
const VERIFIED_BY_ANOTHER_USER_MESSAGE =
	'This GitHub account is already linked to another APICURON profile. Contact APICURON support if this is your account.';

export type GithubAccountView = {
	github_id: string;
	login: string;
	source: GithubAccountSource;
	status: GithubAccountStatus;
	linked_at?: Date;
	first_observed_at: Date;
	pending_report_count?: number; // suggested accounts only: reports that verifying the account would credit
};

/**
 * Links a GitHub account to a user once they have proved with GitHub OAuth that they own it,
 * and lets them list and unlink their GitHub accounts.
 */
@Injectable()
export class GithubLinkService implements OnModuleInit {
	private readonly logger = new Logger(GithubLinkService.name);

	constructor(
		@InjectModel(User.name) private readonly userModel: Model<UserDocument>,
		@InjectModel(Report.name) private readonly reportModel: Model<ReportDocument>,
		@InjectModel(GithubLinkRequest.name) private readonly linkRequestModel: Model<GithubLinkRequestDocument>,
		private readonly oauth: GithubOAuthClient,
		private readonly pendingReports: PendingReportsService,
		private readonly events: EventEmitter2,
	) {}

	onModuleInit() {
		if (!this.oauth.isConfigured()) {
			this.logger.warn('GitHub linking is disabled: GITHUB_OAUTH_CLIENT_ID, _SECRET or _REDIRECT_URI is not set');
		}
	}

	isConfigured(): boolean {
		return this.oauth.isConfigured();
	}

	/** Stores a link request for the user and returns the GitHub page where they approve it. */
	async start(orcid: string): Promise<{ authorize_url: string }> {
		const state = randomUrlSafeToken();
		const codeVerifier = randomUrlSafeToken();
		await this.linkRequestModel.create({ state, orcid, code_verifier: codeVerifier, created_at: new Date() });
		return { authorize_url: this.oauth.authorizeUrl(state, pkceCodeChallenge(codeVerifier)) };
	}

	/** Asks GitHub which account approved the link request, then links that account to the user. */
	async complete(orcid: string, code: string, state: string): Promise<{ github_id: string; login: string }> {
		const request = await this.takeLinkRequest(orcid, state);
		const accessToken = await this.oauth.exchangeCodeForToken(code, request.code_verifier);

		let githubUser: { id: string; login: string };
		try {
			githubUser = await this.oauth.getAuthenticatedUser(accessToken);
		} finally {
			await this.oauth.revokeGrant(accessToken);
		}

		await this.ensureNotVerifiedByAnotherUser(orcid, githubUser.id);
		await this.supersedeOtherUsersAccounts(orcid, githubUser.id);
		await this.saveVerifiedAccount(orcid, githubUser.id, githubUser.login);
		await this.releaseHeldCredit(orcid, githubUser.id);

		return { github_id: githubUser.id, login: githubUser.login };
	}

	/** The user's active and suggested GitHub accounts, with how many reports wait for each suggested one. */
	async listAccounts(orcid: string): Promise<GithubAccountView[]> {
		const user = await this.userModel.findOne({ orcid_id: orcid }, { github_accounts: 1 }).lean();
		const shown: GithubAccountStatus[] = [GithubAccountStatus.ACTIVE, GithubAccountStatus.SUGGESTED];
		const accounts = (user?.github_accounts ?? []).filter((account) => shown.includes(account.status));
		return Promise.all(
			accounts.map(async (account) => ({
				github_id: account.github_id,
				login: account.login,
				source: account.source,
				status: account.status,
				linked_at: account.linked_at,
				first_observed_at: account.first_observed_at,
				...(account.status === GithubAccountStatus.SUGGESTED && {
					pending_report_count: await this.pendingReports.countPendingReportsForContributor(
						account.github_id,
						ContributorIdentifierType.GITHUB,
					),
				}),
			})),
		);
	}

	/** Stops crediting the user through this GitHub account. Credit already released stays. */
	async unlink(orcid: string, githubId: string): Promise<void> {
		const result = await this.userModel.updateOne(
			{
				orcid_id: orcid,
				github_accounts: { $elemMatch: { github_id: githubId, status: GithubAccountStatus.ACTIVE } },
			},
			{ $set: { 'github_accounts.$.status': GithubAccountStatus.UNLINKED } },
		);
		if (result.matchedCount === 0) {
			throw new NotFoundException(
				`Your profile has no linked GitHub account with ID ${githubId}. Reload the page to see your current accounts.`,
			);
		}
	}

	/** Takes the request out of the database, so each request can be completed once, and only by its own user. */
	private async takeLinkRequest(orcid: string, state: string): Promise<GithubLinkRequest> {
		const request = await this.linkRequestModel.findOneAndDelete({ state, orcid }).lean();
		if (!request) {
			throw new BadRequestException(LINK_REQUEST_INVALID_MESSAGE);
		}
		// the TTL index removes old requests only about once a minute
		const ageSeconds = (Date.now() - request.created_at.getTime()) / 1000;
		if (ageSeconds > LINK_REQUEST_LIFETIME_SECONDS) {
			throw new BadRequestException(LINK_REQUEST_INVALID_MESSAGE);
		}
		return request;
	}

	private async ensureNotVerifiedByAnotherUser(orcid: string, githubId: string): Promise<void> {
		const verifiedElsewhere = await this.userModel.exists({
			orcid_id: { $ne: orcid },
			github_accounts: {
				$elemMatch: {
					github_id: githubId,
					source: GithubAccountSource.GITHUB_OAUTH,
					status: GithubAccountStatus.ACTIVE,
				},
			},
		});
		if (verifiedElsewhere) {
			throw new ConflictException(VERIFIED_BY_ANOTHER_USER_MESSAGE);
		}
	}

	/** Verifying with GitHub wins over claims from ORCID records: other users' entries for the account are superseded. */
	private async supersedeOtherUsersAccounts(orcid: string, githubId: string): Promise<void> {
		const previousHolders = await this.userModel
			.find(
				{
					orcid_id: { $ne: orcid },
					github_accounts: { $elemMatch: { github_id: githubId, status: GithubAccountStatus.ACTIVE } },
				},
				{ orcid_id: 1 },
			)
			.lean();

		await this.userModel.updateMany(
			{ orcid_id: { $ne: orcid }, 'github_accounts.github_id': githubId },
			{ $set: { 'github_accounts.$[account].status': GithubAccountStatus.SUPERSEDED } },
			{
				arrayFilters: [
					{
						'account.github_id': githubId,
						'account.status': {
							$in: [GithubAccountStatus.ACTIVE, GithubAccountStatus.CONFLICT, GithubAccountStatus.SUGGESTED],
						},
					},
				],
			},
		);

		for (const holder of previousHolders) {
			await this.warnAboutCreditOfPreviousHolder(holder.orcid_id, orcid, githubId);
		}
	}

	/** Reports already credited to the previous holder are not moved; they are left for manual review. */
	private async warnAboutCreditOfPreviousHolder(previousOrcid: string, orcid: string, githubId: string): Promise<void> {
		const reportCount = await this.reportModel.countDocuments({
			curator_orcid: previousOrcid,
			'metadata.provenance.account.id': githubId,
		});
		this.logger.warn(
			`GitHub account ${githubId} verified by ${orcid} was active for ${previousOrcid}, ` +
				`who has ${reportCount} reports credited through it: credit released to the previous holder needs manual review; ` +
				'reports recorded before report provenance was backfilled are not included in this count',
		);
	}

	/** Makes the user's entry for the account active and verified, adding the entry if they have none. */
	private async saveVerifiedAccount(orcid: string, githubId: string, login: string): Promise<void> {
		const now = new Date();

		const existing = await this.userModel.updateOne(
			{ orcid_id: orcid, 'github_accounts.github_id': githubId },
			{
				$set: {
					'github_accounts.$[account].source': GithubAccountSource.GITHUB_OAUTH,
					'github_accounts.$[account].status': GithubAccountStatus.ACTIVE,
					'github_accounts.$[account].login': login,
					'github_accounts.$[account].linked_at': now,
					'github_accounts.$[account].last_verified_at': now,
				},
			},
			{ arrayFilters: [{ 'account.github_id': githubId }] },
		);
		if (existing.matchedCount > 0) return;

		await this.userModel.updateOne(
			{ orcid_id: orcid, 'github_accounts.github_id': { $ne: githubId } },
			{
				$push: {
					github_accounts: {
						github_id: githubId,
						login,
						source: GithubAccountSource.GITHUB_OAUTH,
						status: GithubAccountStatus.ACTIVE,
						first_observed_at: now,
						linked_at: now,
						last_verified_at: now,
					},
				},
			},
		);
	}

	/** Turns the pending reports held for this GitHub account into reports credited to the user. */
	private async releaseHeldCredit(orcid: string, githubId: string): Promise<void> {
		await this.events.emitAsync(
			UserOrcidIdentifiedEvent.eventName,
			new UserOrcidIdentifiedEvent(githubId, ContributorIdentifierType.GITHUB, orcid),
		);
	}
}
