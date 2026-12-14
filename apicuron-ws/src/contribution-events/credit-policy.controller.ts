import { Controller, Get, Param } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { VersionHeader } from '../plugins/swagger/config';
import { SelectPartnerResourceDto } from '../resources/dto/partner-resources.entity';
import { CreditPolicyService } from './services/credit-policy.service';

/** Public: how a resource's GitHub contributions are turned into credit. */
@ApiTags('Partner Resources')
@ApiHeader(VersionHeader)
@Controller({ path: 'partner-resources', version: '2' })
export class CreditPolicyController {
	constructor(private readonly creditPolicy: CreditPolicyService) {}

	@ApiOperation({
		summary: 'The rules that turn GitHub contributions to a resource into credit',
		description: 'Not found for resources without a GitHub repository: they submit their own reports.',
	})
	@Get(':resource_id/credit-policy')
	async getCreditPolicy(@Param() { resource_id }: SelectPartnerResourceDto) {
		return this.creditPolicy.getPublicPolicy(resource_id);
	}
}
