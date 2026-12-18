import { GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { LeanDocument } from 'mongoose';
import { PrivacyType } from '../../core/enums';
import { PartnerResourceRepository } from '../../core/repositories/partner-resource.repository';
import { ReportMetadata } from '../../core/schemas/components/report-metadata.schema';
import {
	ReportTombstone,
	ReportTombstoneModel,
} from '../../core/schemas/report-tombstone.schema';
import { Report, ReportModel } from '../../core/schemas/reports.schema';
import { User } from '../../core/schemas/user.schema';
import { ExternalEntityAccessRulesService } from '../../resources/partner-resources/services/external-entity-access-rules.service';
import {
	ActiveReportDto,
	RemovedReportDto,
	ReportNotFoundDto,
} from '../dto/public-report.dto';

// a report has its report_id, dates and history set together, by the insert or the migration,
// and a report is public only when its contributor is registered
type PublicReport = LeanDocument<Report> & {
	user: Pick<User, 'displayedName'>;
	metadata: Required<
		Pick<ReportMetadata, 'recorded_at' | 'origin' | 'history'>
	>;
};

const LICENSE_URL = 'https://apicuron.org/about#license';

// the only fields read, so nothing else about the contributor or the report can reach a response
const ACTIVE_REPORT_FIELDS = [
	'report_id',
	'privacy', // read to hide private reports, never returned
	'curator_orcid',
	'user.displayedName',
	'activity_term',
	'term.activity_name',
	'entity_uri',
	'resource_id',
	'resource.resource_name',
	'timestamp',
	'metadata.recorded_at',
	'metadata.origin',
	'metadata.history',
].join(' ');

/** Finds a report by its report_id and describes it to anyone, whether it is stored or removed. */
@Injectable()
export class PublicReportService {
	constructor(
		@InjectModel(Report.name) private readonly reportModel: ReportModel,
		@InjectModel(ReportTombstone.name)
		private readonly tombstoneModel: ReportTombstoneModel,
		private readonly resourceRepository: PartnerResourceRepository,
		private readonly config: ConfigService,
		private readonly externalEntityAccessRules: ExternalEntityAccessRulesService,
	) {}

	/**
	 * Returns the report when it is stored and public.
	 *
	 * @throws GoneException when the report was removed.
	 * @throws NotFoundException when the report_id is unknown or the report is private.
	 */
	async getPublicReport(report_id: string): Promise<ActiveReportDto> {
		const report = await this.reportModel
			.findOne({ report_id }, ACTIVE_REPORT_FIELDS)
			.lean<PublicReport | null>();
		if (report) {
			// not part of the filter: a private report must stop here, not go on to the tombstones
			if (report.privacy !== PrivacyType.public) {
				throw new NotFoundException(describeNotFound(report_id));
			}
			return await this.describeActiveReport(report_id, report);
		}

		const tombstone = await this.tombstoneModel.findOne({ report_id }).lean();
		if (tombstone) {
			throw new GoneException(await this.describeRemovedReport(tombstone));
		}
		throw new NotFoundException(describeNotFound(report_id));
	}

	private async describeActiveReport(
		report_id: string,
		report: PublicReport,
	): Promise<ActiveReportDto> {
		const { recorded_at, origin, history } = report.metadata;
		const [entityAccess] =
			await this.externalEntityAccessRules.getEntityAccessOfReports([report]);
		return {
			report_id,
			url: this.getReportPageUrl(report_id),
			state: 'active',
			contributor: {
				name: report.user.displayedName,
				orcid: report.curator_orcid,
			},
			activity: { name: report.term.activity_name, term: report.activity_term },
			entity: report.entity_uri,
			...entityAccess,
			resource: { id: report.resource_id, name: report.resource.resource_name },
			origin,
			activity_time: report.timestamp,
			created: recorded_at,
			last_modified: history[history.length - 1].at,
			history: history.map(({ type, at }) => ({ type, at })),
			license: LICENSE_URL,
		};
	}

	private async describeRemovedReport(
		tombstone: LeanDocument<ReportTombstone>,
	): Promise<RemovedReportDto> {
		const { report_id, resource_id, recorded_at, removed_at } = tombstone;
		// a tombstone holds no copy of the resource, which may have been deleted since
		const resource = await this.resourceRepository.findOne({ resource_id });
		return {
			report_id,
			state: 'removed',
			created: recorded_at,
			removed_at,
			resource: {
				id: resource_id,
				name: resource?.resource_name ?? resource_id,
			},
		};
	}

	private getReportPageUrl(report_id: string): string {
		const frontendHost = this.config.getOrThrow<string>('FRONTEND_HOST');
		return new URL(`reports/${report_id}`, frontendHost).href;
	}
}

function describeNotFound(report_id: string): ReportNotFoundDto {
	return { report_id, state: 'not_found' };
}
