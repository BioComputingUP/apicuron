import { BadRequestException, ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { UserOrcidIdentifiedEvent } from '../auth/users/events/orcid-identified.event';
import { ContributorIdentifierType } from '../core/enums';
import {
	GithubAccount,
	GithubAccountSource,
	GithubAccountStatus,
} from '../core/schemas/components/github-account.schema';
import { Report } from '../core/schemas/reports.schema';
import { User } from '../core/schemas/user.schema';
import { PendingReportsService } from '../pending_reports/services/pending-reports.service';
import { pkceCodeChallenge } from '../util/pkce.helper';
import { GithubLinkRequest } from './github-link-request.schema';
import { GithubLinkService } from './github-link.service';
import { GithubOAuthClient } from './github-oauth.client';

const ORCID = '0000-0001-0000-0001';
const OTHER_ORCID = '0000-0002-0000-0002';
const GITHUB_ID = '583231';

describe('GithubLinkService', () => {
	let service: GithubLinkService;
	let userModel: {
		findOne: jest.Mock;
		find: jest.Mock;
		exists: jest.Mock;
		updateOne: jest.Mock;
		updateMany: jest.Mock;
	};
	let reportModel: { countDocuments: jest.Mock };
	let linkRequestModel: { create: jest.Mock; findOneAndDelete: jest.Mock };
	let oauth: {
		isConfigured: jest.Mock;
		authorizeUrl: jest.Mock;
		exchangeCodeForToken: jest.Mock;
		getAuthenticatedUser: jest.Mock;
		revokeGrant: jest.Mock;
	};
	let pendingReports: { countPendingReportsForContributor: jest.Mock };
	let events: { emitAsync: jest.Mock };
	let warn: jest.SpyInstance;

	const lean = (value: unknown) => ({ lean: jest.fn().mockResolvedValue(value) });

	function givenLinkRequest(createdSecondsAgo = 10) {
		linkRequestModel.findOneAndDelete.mockReturnValue(
			lean({
				state: 'the-state',
				orcid: ORCID,
				code_verifier: 'the-verifier',
				created_at: new Date(Date.now() - createdSecondsAgo * 1000),
			}),
		);
	}

	function givenActiveHolders(orcids: string[]) {
		userModel.find.mockReturnValue(lean(orcids.map((orcid_id) => ({ orcid_id }))));
	}

	function userUpdateOneCalls() {
		return userModel.updateOne.mock.calls.map(([filter, update, options]) => ({ filter, update, options }));
	}

	beforeEach(async () => {
		userModel = {
			findOne: jest.fn(),
			find: jest.fn().mockReturnValue(lean([])),
			exists: jest.fn().mockResolvedValue(null),
			updateOne: jest.fn().mockResolvedValue({ matchedCount: 0 }),
			updateMany: jest.fn().mockResolvedValue({}),
		};
		reportModel = { countDocuments: jest.fn().mockResolvedValue(0) };
		linkRequestModel = { create: jest.fn(), findOneAndDelete: jest.fn() };
		oauth = {
			isConfigured: jest.fn().mockReturnValue(true),
			authorizeUrl: jest.fn().mockReturnValue('https://github.com/login/oauth/authorize?x'),
			exchangeCodeForToken: jest.fn().mockResolvedValue('the-access-token'),
			getAuthenticatedUser: jest.fn().mockResolvedValue({ id: GITHUB_ID, login: 'octocat' }),
			revokeGrant: jest.fn().mockResolvedValue(undefined),
		};
		pendingReports = { countPendingReportsForContributor: jest.fn().mockResolvedValue(0) };
		events = { emitAsync: jest.fn().mockResolvedValue([]) };

		const module = await Test.createTestingModule({
			providers: [
				GithubLinkService,
				{ provide: getModelToken(User.name), useValue: userModel },
				{ provide: getModelToken(Report.name), useValue: reportModel },
				{ provide: getModelToken(GithubLinkRequest.name), useValue: linkRequestModel },
				{ provide: GithubOAuthClient, useValue: oauth },
				{ provide: PendingReportsService, useValue: pendingReports },
				{ provide: EventEmitter2, useValue: events },
			],
		}).compile();

		service = module.get(GithubLinkService);
		warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
		givenLinkRequest();
	});

	afterEach(() => jest.restoreAllMocks());

	describe('start', () => {
		it('stores a link request and sends the S256 challenge of its verifier to GitHub', async () => {
			const result = await service.start(ORCID);

			const stored = linkRequestModel.create.mock.calls[0][0];
			expect(stored.orcid).toBe(ORCID);
			expect(stored.state).toMatch(/^[\w-]{43}$/);
			expect(stored.code_verifier).toMatch(/^[\w-]{43}$/);
			expect(stored.state).not.toBe(stored.code_verifier);
			expect(oauth.authorizeUrl).toHaveBeenCalledWith(stored.state, pkceCodeChallenge(stored.code_verifier));
			expect(result).toEqual({ authorize_url: 'https://github.com/login/oauth/authorize?x' });
		});
	});

	describe('complete', () => {
		it('links a new account, revokes the grant and releases held credit', async () => {
			const result = await service.complete(ORCID, 'the-code', 'the-state');

			expect(linkRequestModel.findOneAndDelete).toHaveBeenCalledWith({ state: 'the-state', orcid: ORCID });
			expect(oauth.exchangeCodeForToken).toHaveBeenCalledWith('the-code', 'the-verifier');
			expect(oauth.revokeGrant).toHaveBeenCalledWith('the-access-token');

			const [, pushed] = userUpdateOneCalls();
			expect(pushed.filter).toEqual({ orcid_id: ORCID, 'github_accounts.github_id': { $ne: GITHUB_ID } });
			expect(pushed.update.$push.github_accounts).toMatchObject({
				github_id: GITHUB_ID,
				login: 'octocat',
				source: GithubAccountSource.GITHUB_OAUTH,
				status: GithubAccountStatus.ACTIVE,
				first_observed_at: expect.any(Date),
				linked_at: expect.any(Date),
			});

			expect(events.emitAsync).toHaveBeenCalledWith(
				UserOrcidIdentifiedEvent.eventName,
				new UserOrcidIdentifiedEvent(GITHUB_ID, ContributorIdentifierType.GITHUB, ORCID),
			);
			expect(result).toEqual({ github_id: GITHUB_ID, login: 'octocat' });
		});

		it('adds a second account without touching the user’s other entries', async () => {
			await service.complete(ORCID, 'the-code', 'the-state');

			const [updateExisting, push] = userUpdateOneCalls();
			expect(updateExisting.filter).toEqual({ orcid_id: ORCID, 'github_accounts.github_id': GITHUB_ID });
			expect(updateExisting.options).toEqual({ arrayFilters: [{ 'account.github_id': GITHUB_ID }] });
			expect(Object.keys(push.update)).toEqual(['$push']);
		});

		// a suggested entry and an own active entry from the ORCID record take the same path
		it('upgrades the user’s existing entry for the account to verified and active', async () => {
			userModel.updateOne.mockResolvedValueOnce({ matchedCount: 1 });

			await service.complete(ORCID, 'the-code', 'the-state');

			expect(userModel.updateOne).toHaveBeenCalledTimes(1);
			const [{ update }] = userUpdateOneCalls();
			expect(update.$set).toMatchObject({
				'github_accounts.$[account].source': GithubAccountSource.GITHUB_OAUTH,
				'github_accounts.$[account].status': GithubAccountStatus.ACTIVE,
				'github_accounts.$[account].login': 'octocat',
				'github_accounts.$[account].linked_at': expect.any(Date),
			});
		});

		it('supersedes other users’ active, conflict and suggested entries', async () => {
			await service.complete(ORCID, 'the-code', 'the-state');

			const [filter, update, options] = userModel.updateMany.mock.calls[0];
			expect(filter).toEqual({ orcid_id: { $ne: ORCID }, 'github_accounts.github_id': GITHUB_ID });
			expect(update).toEqual({ $set: { 'github_accounts.$[account].status': GithubAccountStatus.SUPERSEDED } });
			expect(options.arrayFilters[0]['account.status'].$in.sort()).toEqual(
				[GithubAccountStatus.ACTIVE, GithubAccountStatus.CONFLICT, GithubAccountStatus.SUGGESTED].sort(),
			);
		});

		it('warns with the report count only for users who had the account active', async () => {
			givenActiveHolders([OTHER_ORCID]);
			reportModel.countDocuments.mockResolvedValue(3);

			await service.complete(ORCID, 'the-code', 'the-state');

			expect(userModel.find.mock.calls[0][0].github_accounts.$elemMatch.status).toBe(GithubAccountStatus.ACTIVE);
			expect(reportModel.countDocuments).toHaveBeenCalledWith({
				curator_orcid: OTHER_ORCID,
				'metadata.provenance.account.id': GITHUB_ID,
			});
			expect(warn).toHaveBeenCalledTimes(1);
			const message: string = warn.mock.calls[0][0];
			for (const part of [OTHER_ORCID, ORCID, GITHUB_ID, '3 reports']) expect(message).toContain(part);
			expect(message).toContain(
				'credit released to the previous holder needs manual review; reports recorded before report provenance was backfilled are not included in this count',
			);
			for (const secret of ['the-access-token', 'the-code', 'the-verifier', 'the-state']) {
				expect(message).not.toContain(secret);
			}
		});

		it('logs no warning when no other user had the account active', async () => {
			await service.complete(ORCID, 'the-code', 'the-state');

			expect(reportModel.countDocuments).not.toHaveBeenCalled();
			expect(warn).not.toHaveBeenCalled();
		});

		it('refuses with 409 and changes nothing when another user verified the account with GitHub', async () => {
			userModel.exists.mockResolvedValue({ _id: 'other' });

			const failure = service.complete(ORCID, 'the-code', 'the-state');

			await expect(failure).rejects.toThrow(ConflictException);
			await expect(failure).rejects.toThrow(
				'This GitHub account is already linked to another APICURON profile. Contact APICURON support if this is your account.',
			);
			expect(userModel.exists).toHaveBeenCalledWith({
				orcid_id: { $ne: ORCID },
				github_accounts: {
					$elemMatch: {
						github_id: GITHUB_ID,
						source: GithubAccountSource.GITHUB_OAUTH,
						status: GithubAccountStatus.ACTIVE,
					},
				},
			});
			expect(userModel.updateMany).not.toHaveBeenCalled();
			expect(userModel.updateOne).not.toHaveBeenCalled();
			expect(events.emitAsync).not.toHaveBeenCalled();
		});

		it.each([
			['is missing or was started by another user', () => linkRequestModel.findOneAndDelete.mockReturnValue(lean(null))],
			['has expired', () => givenLinkRequest(601)],
		])('rejects a link request that %s before calling GitHub', async (_, arrange) => {
			arrange();

			await expect(service.complete(ORCID, 'the-code', 'the-state')).rejects.toThrow(BadRequestException);
			expect(oauth.exchangeCodeForToken).not.toHaveBeenCalled();
		});

		it('passes on a token exchange failure without writing anything', async () => {
			oauth.exchangeCodeForToken.mockRejectedValue(new BadRequestException('expired'));

			await expect(service.complete(ORCID, 'the-code', 'the-state')).rejects.toThrow(BadRequestException);
			expect(oauth.revokeGrant).not.toHaveBeenCalled();
			expect(userModel.updateOne).not.toHaveBeenCalled();
		});

		it('still revokes the grant when reading the GitHub user fails', async () => {
			oauth.getAuthenticatedUser.mockRejectedValue(new Error('GitHub down'));

			await expect(service.complete(ORCID, 'the-code', 'the-state')).rejects.toThrow('GitHub down');
			expect(oauth.revokeGrant).toHaveBeenCalledWith('the-access-token');
			expect(userModel.updateOne).not.toHaveBeenCalled();
		});
	});

	describe('listAccounts', () => {
		const account = (github_id: string, status: GithubAccount['status']): GithubAccount => ({
			github_id,
			login: `login-${github_id}`,
			source: GithubAccountSource.ORCID_RESEARCHER_URL,
			status,
			first_observed_at: new Date(0),
			last_verified_at: new Date(0),
		});

		it('returns only active and suggested accounts', async () => {
			userModel.findOne.mockReturnValue(
				lean({ github_accounts: Object.values(GithubAccountStatus).map((status, i) => account(String(i), status)) }),
			);

			const accounts = await service.listAccounts(ORCID);

			expect(accounts.map((a) => a.status).sort()).toEqual(
				[GithubAccountStatus.ACTIVE, GithubAccountStatus.SUGGESTED].sort(),
			);
		});

		it('counts the pending reports of suggested accounts only', async () => {
			userModel.findOne.mockReturnValue(
				lean({
					github_accounts: [account('1', GithubAccountStatus.ACTIVE), account('2', GithubAccountStatus.SUGGESTED)],
				}),
			);
			pendingReports.countPendingReportsForContributor.mockResolvedValue(12);

			const [active, suggested] = await service.listAccounts(ORCID);

			expect(Object.keys(active).sort()).toEqual(
				['first_observed_at', 'github_id', 'linked_at', 'login', 'source', 'status'].sort(),
			);
			expect(suggested.pending_report_count).toBe(12);
			expect(pendingReports.countPendingReportsForContributor).toHaveBeenCalledTimes(1);
			expect(pendingReports.countPendingReportsForContributor).toHaveBeenCalledWith(
				'2',
				ContributorIdentifierType.GITHUB,
			);
		});
	});

	describe('unlink', () => {
		it('sets an active entry to unlinked', async () => {
			userModel.updateOne.mockResolvedValue({ matchedCount: 1 });

			await service.unlink(ORCID, GITHUB_ID);

			expect(userModel.updateOne).toHaveBeenCalledWith(
				{
					orcid_id: ORCID,
					github_accounts: { $elemMatch: { github_id: GITHUB_ID, status: GithubAccountStatus.ACTIVE } },
				},
				{ $set: { 'github_accounts.$.status': GithubAccountStatus.UNLINKED } },
			);
		});

		it('answers 404 when the user has no active entry for the account', async () => {
			userModel.updateOne.mockResolvedValue({ matchedCount: 0 });

			await expect(service.unlink(ORCID, GITHUB_ID)).rejects.toThrow(NotFoundException);
		});
	});

	it('warns at startup when the OAuth app is not configured', () => {
		oauth.isConfigured.mockReturnValue(false);

		service.onModuleInit();

		expect(warn).toHaveBeenCalledTimes(1);
	});
});
