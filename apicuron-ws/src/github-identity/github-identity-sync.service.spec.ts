import { Logger } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import {
	GithubAccount,
	GithubAccountSource,
	GithubAccountStatus,
} from '../core/schemas/components/github-account.schema';
import { User } from '../core/schemas/user.schema';
import { GithubIdentitySyncService } from './github-identity-sync.service';
import { GithubUsersClient } from './github-users.client';

const ORCID = '0000-0001-2345-6789';

function account(overrides: Partial<GithubAccount> = {}): GithubAccount {
	return {
		github_id: '42',
		login: 'octocat',
		source: GithubAccountSource.ORCID_RESEARCHER_URL,
		status: GithubAccountStatus.ACTIVE,
		first_observed_at: new Date('2026-01-01T00:00:00.000Z'),
		last_verified_at: new Date('2026-01-01T00:00:00.000Z'),
		...overrides,
	};
}

describe('GithubIdentitySyncService', () => {
	let service: GithubIdentitySyncService;
	let userModel: { findOne: jest.Mock; updateOne: jest.Mock; updateMany: jest.Mock };
	let github: { findUserId: jest.Mock };

	function givenUser(links: string[], github_accounts: GithubAccount[]) {
		userModel.findOne.mockReturnValue({
			lean: jest.fn().mockResolvedValue({ links: links.map((url) => ({ url })), github_accounts }),
		});
	}

	beforeEach(async () => {
		userModel = {
			findOne: jest.fn(),
			updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
			updateMany: jest.fn(),
		};
		github = { findUserId: jest.fn() };

		const module = await Test.createTestingModule({
			providers: [
				GithubIdentitySyncService,
				{ provide: getModelToken(User.name), useValue: userModel },
				{ provide: GithubUsersClient, useValue: github },
			],
		}).compile();

		service = module.get(GithubIdentitySyncService);
		jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
	});

	afterEach(() => jest.restoreAllMocks());

	it('adds a new GitHub URL as a suggested entry, guarded against a duplicate ID', async () => {
		givenUser(['https://github.com/octocat'], []);
		github.findUserId.mockResolvedValue('42');

		await service.syncUser(ORCID);

		expect(userModel.updateOne).toHaveBeenCalledTimes(1);
		const [filter, update] = userModel.updateOne.mock.calls[0];
		expect(filter).toEqual({ orcid_id: ORCID, 'github_accounts.github_id': { $ne: '42' } });
		expect(update.$push.github_accounts).toMatchObject({
			github_id: '42',
			login: 'octocat',
			source: GithubAccountSource.ORCID_RESEARCHER_URL,
			status: GithubAccountStatus.SUGGESTED,
		});
	});

	it.each(Object.values(GithubAccountStatus))(
		'keeps the status of an existing %s entry and only refreshes login and last_verified_at',
		async (status) => {
			givenUser(['https://github.com/OctoCat'], [account({ status })]);

			await service.syncUser(ORCID);

			expect(github.findUserId).not.toHaveBeenCalled();
			expect(userModel.updateOne).toHaveBeenCalledTimes(1);
			const [filter, update, options] = userModel.updateOne.mock.calls[0];
			expect(filter).toEqual({ orcid_id: ORCID });
			expect(Object.keys(update.$set).sort()).toEqual([
				'github_accounts.$[account].last_verified_at',
				'github_accounts.$[account].login',
			]);
			expect(options).toEqual({ arrayFilters: [{ 'account.github_id': '42' }] });
		},
	);

	it.each([GithubAccountStatus.UNLINKED, GithubAccountStatus.SUPERSEDED])(
		'does not reactivate a %s entry renamed on GitHub',
		async (status) => {
			givenUser(['https://github.com/new-name'], [account({ login: 'old-name', status })]);
			github.findUserId.mockResolvedValue('42');

			await service.syncUser(ORCID);

			expect(userModel.updateOne).toHaveBeenCalledTimes(1);
			const [, update] = userModel.updateOne.mock.calls[0];
			expect(update.$set['github_accounts.$[account].login']).toBe('new-name');
			expect(update.$push).toBeUndefined();
			expect(JSON.stringify(update)).not.toContain('status');
		},
	);

	it('never touches other users', async () => {
		givenUser(['https://github.com/octocat'], []);
		github.findUserId.mockResolvedValue('42');

		await service.syncUser(ORCID);

		expect(userModel.updateMany).not.toHaveBeenCalled();
		for (const [filter] of userModel.updateOne.mock.calls) {
			expect(filter.orcid_id).toBe(ORCID);
		}
	});

	it('ignores a login GitHub does not know', async () => {
		givenUser(['https://github.com/ghost'], []);
		github.findUserId.mockResolvedValue(null);

		await service.syncUser(ORCID);

		expect(userModel.updateOne).not.toHaveBeenCalled();
	});

	it('does nothing for an unknown user', async () => {
		userModel.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });

		await service.syncUser(ORCID);

		expect(github.findUserId).not.toHaveBeenCalled();
		expect(userModel.updateOne).not.toHaveBeenCalled();
	});
});
