import { Report } from '../core/schemas/reports.schema';

/** The fields that identify a report: the unique index of reports and of report tombstones. */
export const REPORT_KEY_FIELDS = [
	'resource_id',
	'league',
	'entity_uri',
	'activity_term',
	'curator_orcid',
	'timestamp',
] as const;
export type ReportKey = Pick<Report, (typeof REPORT_KEY_FIELDS)[number]>;

/** The key of a report, usable as a filter on reports and report tombstones. */
export function getReportKey(report: ReportKey): ReportKey {
	const { resource_id, league, entity_uri, activity_term, curator_orcid, timestamp } =
		report;
	return { resource_id, league, entity_uri, activity_term, curator_orcid, timestamp };
}

/** The key as one string, to match reports with each other in memory. */
export function reportKeyToString(report: ReportKey): string {
	return JSON.stringify([
		report.resource_id,
		report.league,
		report.entity_uri,
		report.activity_term,
		report.curator_orcid,
		new Date(report.timestamp).toISOString(),
	]);
}
