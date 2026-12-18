import { ApiProperty } from '@nestjs/swagger';
import { EntityAccess } from '../../core/schemas/components/entity-access-rule.schema';
import {
	ReportHistoryType,
	ReportOrigin,
} from '../../core/schemas/components/report-metadata.schema';
import {
	ENTITY_ACCESS_API_PROPERTY,
	ENTITY_ACCESS_JUSTIFICATION_API_PROPERTY,
} from './entity-access.api-property';

export class PublicContributorDto {
	name: string; // the name the contributor chose to display
	orcid: string; // the ORCID iD, without the orcid.org URL
}

export class PublicActivityDto {
	name: string; // readable name of the activity
	term: string; // identifier of the activity within the resource
}

export class PublicResourceDto {
	id: string; // the resource_id
	name: string; // readable name of the resource
}

export class PublicHistoryEntryDto {
	@ApiProperty({ enum: Object.values(ReportHistoryType) })
	type: ReportHistoryType; // what happened to the report

	at: Date; // when it happened
}

/** A public report, as anyone can read it. */
export class ActiveReportDto {
	report_id: string; // the permanent identifier of the report
	url: string; // the report page

	@ApiProperty({ enum: ['active'] })
	state: 'active';

	contributor: PublicContributorDto; // who is credited
	activity: PublicActivityDto; // what is credited
	entity: string; // what was worked on, as the resource submitted it

	@ApiProperty(ENTITY_ACCESS_API_PROPERTY)
	entity_access: EntityAccess;

	@ApiProperty(ENTITY_ACCESS_JUSTIFICATION_API_PROPERTY)
	entity_access_justification?: string;

	resource: PublicResourceDto; // the resource the contribution was made to

	@ApiProperty({ enum: Object.values(ReportOrigin) })
	origin: ReportOrigin; // submitted by the resource, or derived from a contribution event

	activity_time: Date; // when the contribution was made
	created: Date; // when APICURON first recorded the report
	last_modified: Date; // the date of the latest history entry
	history: PublicHistoryEntryDto[]; // oldest first
	license: string; // the licence of the data
}

export class ActiveReportResponseDto {
	data: ActiveReportDto;
}

/** What is told about a removed report: no contributor, activity or entity. */
export class RemovedReportDto {
	report_id: string; // the permanent identifier of the report

	@ApiProperty({ enum: ['removed'] })
	state: 'removed';

	created: Date; // when APICURON first recorded the report
	removed_at: Date; // when the report was removed
	resource: PublicResourceDto; // the resource the contribution was made to
}

/** The same for an unknown report and a private one. */
export class ReportNotFoundDto {
	report_id: string; // the identifier that was asked for

	@ApiProperty({ enum: ['not_found'] })
	state: 'not_found';
}
