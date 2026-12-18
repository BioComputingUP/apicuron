import {
	Provenance,
	ReportHistoryType,
	ReportMetadata,
	ReportOrigin,
} from '../core/schemas/components/report-metadata.schema';
import { ReportTombstone } from '../core/schemas/report-tombstone.schema';

/**
 * The metadata of a report stored for the first time. provenance is left out when there is none,
 * so reports that did not come from a contribution event have no provenance field.
 */
export function createReportMetadata(
	origin: ReportOrigin,
	provenance?: Provenance,
	recorded_at: Date = new Date(),
): ReportMetadata {
	return {
		recorded_at,
		origin,
		...(provenance && { provenance }),
		history: [{ type: ReportHistoryType.CREATED, at: recorded_at }],
	};
}

/**
 * The metadata of a removed report stored again: it keeps the recording date and history
 * of its tombstone, and the history gains the restoration.
 */
export function restoreReportMetadata(
	origin: ReportOrigin,
	provenance: Provenance | undefined,
	tombstone: ReportTombstone,
	restored_at: Date,
): ReportMetadata {
	return {
		recorded_at: tombstone.recorded_at,
		origin,
		...(provenance && { provenance }),
		history: [
			...tombstone.history,
			{ type: ReportHistoryType.RESTORED, at: restored_at },
		],
	};
}
