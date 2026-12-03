import { ServiceUnavailableException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { User } from '../core/schemas/user.schema';
import { CompleteGithubLinkDto } from './dto/complete-github-link.dto';
import { GithubLinkController } from './github-link.controller';
import { GithubLinkService } from './github-link.service';

// the real file loads the app configuration, which does not exist in tests
jest.mock('../plugins/swagger/config', () => ({ VersionHeader: { name: 'version' } }));

const user = { orcid_id: '0000-0001-0000-0001' } as User;

describe('GithubLinkController', () => {
	let linkService: jest.Mocked<
		Pick<GithubLinkService, 'isConfigured' | 'start' | 'complete' | 'listAccounts' | 'unlink'>
	>;
	let controller: GithubLinkController;

	beforeEach(() => {
		linkService = {
			isConfigured: jest.fn().mockReturnValue(true),
			start: jest.fn().mockResolvedValue({ authorize_url: 'https://github.com/login/oauth/authorize?x' }),
			complete: jest.fn().mockResolvedValue({ github_id: '42', login: 'octocat' }),
			listAccounts: jest.fn().mockResolvedValue([]),
			unlink: jest.fn().mockResolvedValue(undefined),
		};
		controller = new GithubLinkController(linkService as unknown as GithubLinkService);
	});

	it('acts for the logged-in user on every route', async () => {
		await controller.start(user);
		await controller.complete(user, { code: 'the-code', state: 'the-state' });
		await controller.listAccounts(user);
		await controller.unlink(user, '42');

		expect(linkService.start).toHaveBeenCalledWith(user.orcid_id);
		expect(linkService.complete).toHaveBeenCalledWith(user.orcid_id, 'the-code', 'the-state');
		expect(linkService.listAccounts).toHaveBeenCalledWith(user.orcid_id);
		expect(linkService.unlink).toHaveBeenCalledWith(user.orcid_id, '42');
	});

	it('answers 503 on every route when GitHub linking is not configured', async () => {
		linkService.isConfigured.mockReturnValue(false);

		for (const call of [
			() => controller.start(user),
			() => controller.complete(user, { code: 'c', state: 's' }),
			() => controller.listAccounts(user),
			() => controller.unlink(user, '42'),
		]) {
			await expect(call()).rejects.toThrow(
				new ServiceUnavailableException('GitHub linking is not configured on this server.'),
			);
		}
		expect(linkService.start).not.toHaveBeenCalled();
	});
});

describe('CompleteGithubLinkDto', () => {
	// the same options as the global ValidationPipe
	const errorsFor = async (body: object) => {
		const errors = await validate(plainToInstance(CompleteGithubLinkDto, body), {
			stopAtFirstError: true,
			whitelist: true,
		});
		return errors.flatMap((e) => Object.values(e.constraints ?? {}));
	};

	it('accepts a code and a state', async () => {
		await expect(errorsFor({ code: 'abc', state: 'def' })).resolves.toEqual([]);
	});

	it('says what to do when the code is missing', async () => {
		await expect(errorsFor({ code: '', state: 'def' })).resolves.toEqual([
			'code is missing: open the link from GitHub again or start linking again',
		]);
	});
});
