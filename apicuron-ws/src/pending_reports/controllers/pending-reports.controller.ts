import { Controller, Get, Param } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { VersionHeader } from '../../plugins/swagger/config';
import { SelectPartnerResourceDto } from '../../resources/dto/partner-resources.entity';
import { PendingReportsService } from '../services/pending-reports.service';

@ApiTags('Pending reports')
@ApiHeader(VersionHeader)
@Controller({ path: 'pending-reports', version: '2' })
export class PendingReportsController {
	constructor(private readonly pendingReports: PendingReportsService) {}

	@ApiOperation({
		description: 'How many reports of a resource are waiting for their contributor to link a GitHub account',
	})
	@Get('resources/:resource_id/count')
	async countForResource(@Param() { resource_id }: SelectPartnerResourceDto) {
		return { count: await this.pendingReports.countPendingReportsForResource(resource_id) };
	}
}
