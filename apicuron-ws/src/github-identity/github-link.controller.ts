import { Body, Controller, Delete, Get, HttpCode, Param, Post, ServiceUnavailableException } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthProtected } from '../auth/decorators/auth.decorator';
import { UserReq } from '../auth/decorators/applyUser.decorator';
import { User } from '../core/schemas/user.schema';
import { VersionHeader } from '../plugins/swagger/config';
import { CompleteGithubLinkDto } from './dto/complete-github-link.dto';
import { GithubLinkService } from './github-link.service';

@ApiTags('GitHub linking')
@ApiHeader(VersionHeader)
@Controller({ path: 'github-link', version: '2' })
@AuthProtected()
export class GithubLinkController {
	constructor(private readonly linkService: GithubLinkService) {}

	@ApiOperation({ description: 'Starts linking a GitHub account; returns the GitHub page to send the user to' })
	@Post('start')
	async start(@UserReq() user: User) {
		this.ensureConfigured();
		return this.linkService.start(user.orcid_id);
	}

	@ApiOperation({ description: 'Completes linking with the code and state GitHub put in the callback URL' })
	@Post('complete')
	@HttpCode(200)
	async complete(@UserReq() user: User, @Body() body: CompleteGithubLinkDto) {
		this.ensureConfigured();
		return this.linkService.complete(user.orcid_id, body.code, body.state);
	}

	@ApiOperation({ description: 'The logged-in user’s active and suggested GitHub accounts' })
	@Get('accounts')
	async listAccounts(@UserReq() user: User) {
		this.ensureConfigured();
		return this.linkService.listAccounts(user.orcid_id);
	}

	@ApiOperation({ description: 'Unlinks one of the logged-in user’s active GitHub accounts' })
	@Delete('accounts/:githubId')
	@HttpCode(204)
	async unlink(@UserReq() user: User, @Param('githubId') githubId: string) {
		this.ensureConfigured();
		await this.linkService.unlink(user.orcid_id, githubId);
	}

	private ensureConfigured() {
		if (!this.linkService.isConfigured()) {
			throw new ServiceUnavailableException('GitHub linking is not configured on this server.');
		}
	}
}
