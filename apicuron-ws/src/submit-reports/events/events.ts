import { LeanDocument } from 'mongoose';
import { League } from '../../core/schemas/league/league.schema';
import { Report, ReportDocument } from '../../core/schemas/reports.schema';
import {
	PartnerResource,
	PartnerResourceDocument,
} from '../../core/schemas/resource/partner-resource.schema';
import { Term, TermDocument } from '../../core/schemas/terms.schema';
import { User, UserDocument } from '../../core/schemas/user.schema';
import { ReportDto } from '../../reports/dto/report.dto';

export const ManyReportsSubmittedEvent = 'post.report.insert.many';
export interface IManyReportsSubmittedEventPayload {
	reports: ReportDocument[] | LeanDocument<Report>[] | ReportDto[];
	resources: PartnerResourceDocument[];
	users: UserDocument[];
	terms: TermDocument[];
}

export const ReportSubmittedEvent = 'post.report.insert.single';
export interface IReportSubmittedEventPayload {
	report: Report;
	term: Term;
	resource: PartnerResource;
	user?: User | null;
	league_data: League;
}

/** Reports of these resources were added or removed in bulk: their aggregates are recomputed whole. */
export class BulkSubmissionEvent {
	constructor(public readonly resource_ids: string[]) {}
}
