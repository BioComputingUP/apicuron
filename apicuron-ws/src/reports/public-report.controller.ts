import { Controller, Get, Param, VERSION_NEUTRAL } from '@nestjs/common';
import {
	ApiGoneResponse,
	ApiNotFoundResponse,
	ApiOkResponse,
	ApiOperation,
	ApiTags,
} from '@nestjs/swagger';
import {
	ActiveReportResponseDto,
	RemovedReportDto,
	ReportNotFoundDto,
} from './dto/public-report.dto';
import { PublicReportService } from './services/public-report.service';

/**
 * Opens a report by its permanent identifier. It has no guard and answers whatever the version
 * header is, so the link works in a browser.
 */
@ApiTags('Reports')
@Controller({ path: 'reports', version: VERSION_NEUTRAL })
export class PublicReportController {
	constructor(private readonly publicReportService: PublicReportService) {}

	@ApiOperation({ summary: 'Get a public report by its report ID' })
	@ApiOkResponse({ description: 'The report', type: ActiveReportResponseDto })
	@ApiGoneResponse({
		description: 'The report was removed',
		type: RemovedReportDto,
	})
	@ApiNotFoundResponse({
		description: 'No public report has this ID',
		type: ReportNotFoundDto,
	})
	@Get(':report_id')
	async getReport(
		@Param('report_id') report_id: string,
	): Promise<ActiveReportResponseDto> {
		// wrapped here, as the global interceptor only wraps requests with the version header
		return { data: await this.publicReportService.getPublicReport(report_id) };
	}
}
