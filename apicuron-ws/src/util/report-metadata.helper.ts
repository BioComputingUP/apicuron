import {
	Provenance,
	ReportMetadata,
	ReportOrigin,
} from '../core/schemas/components/report-metadata.schema';

/**
 * The metadata of a report stored now. provenance is left out when there is none,
 * so reports that did not come from a contribution event have no provenance field.
 */
export function createReportMetadata(
	origin: ReportOrigin,
	provenance?: Provenance,
	recorded_at: Date = new Date(),
): ReportMetadata {
	return { recorded_at, origin, ...(provenance && { provenance }) };
}
