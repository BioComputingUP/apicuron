import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
	GithubAccount,
	GithubAccountSource,
	GithubAccountStatus,
} from '../core/schemas/components/github-account.schema';
import { User, UserDocument } from '../core/schemas/user.schema';
import { githubLoginsFromLinks } from './github-profile-links';
import { GithubUsersClient } from './github-users.client';

/**
 * Turns the GitHub profile URLs on a user's ORCID record into suggested GitHub accounts.
 * A suggestion gives no credit; the user has to verify it with GitHub to make it active.
 */
@Injectable()
export class GithubIdentitySyncService {
	private readonly logger = new Logger(GithubIdentitySyncService.name);

	constructor(
		@InjectModel(User.name) private readonly userModel: Model<UserDocument>,
		private readonly github: GithubUsersClient,
	) {}

	/**
	 * For each GitHub URL on the ORCID record: an account the user already has only gets its login and
	 * last_verified_at updated (its status never changes); a new account is added as a suggestion.
	 */
	async syncUser(orcid: string): Promise<void> {
		const user = await this.userModel.findOne({ orcid_id: orcid }, { links: 1, github_accounts: 1 }).lean();
		if (!user) return;

		const userAccounts = user.github_accounts ?? [];

		for (const login of githubLoginsFromLinks(user.links ?? [])) {
			const githubId = await this.findGithubId(login, userAccounts);
			if (!githubId) {
				this.logger.warn(`Ignoring GitHub link "${login}" for ${orcid}: not found or an organisation`);
				continue;
			}

			const alreadyHasAccount = userAccounts.some((account) => account.github_id === githubId);
			if (alreadyHasAccount) {
				await this.updateLoginAndVerifiedDate(orcid, githubId, login);
			} else {
				await this.addSuggestedAccount(orcid, githubId, login);
			}
		}
	}

	/** Takes the ID from the user's own accounts when the login is already stored, to save a GitHub call. */
	private async findGithubId(login: string, userAccounts: GithubAccount[]): Promise<string | null> {
		const stored = userAccounts.find((account) => account.login.toLowerCase() === login.toLowerCase()); // GitHub logins are case-insensitive
		return stored ? stored.github_id : this.github.findUserId(login);
	}

	private async updateLoginAndVerifiedDate(orcid: string, githubId: string, login: string): Promise<void> {
		await this.userModel.updateOne(
			{ orcid_id: orcid },
			{
				$set: {
					'github_accounts.$[account].login': login,
					'github_accounts.$[account].last_verified_at': new Date(),
				},
			},
			{ arrayFilters: [{ 'account.github_id': githubId }] },
		);
	}

	private async addSuggestedAccount(orcid: string, githubId: string, login: string): Promise<void> {
		const now = new Date();
		await this.userModel.updateOne(
			// skips the push if an entry for this ID was added since the user was read
			{ orcid_id: orcid, 'github_accounts.github_id': { $ne: githubId } },
			{
				$push: {
					github_accounts: {
						github_id: githubId,
						login,
						source: GithubAccountSource.ORCID_RESEARCHER_URL,
						status: GithubAccountStatus.SUGGESTED,
						first_observed_at: now,
						last_verified_at: now,
					},
				},
			},
		);
	}
}
