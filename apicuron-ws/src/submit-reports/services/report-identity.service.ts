import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'crypto';
import {
	Provenance,
	ReportHistoryType,
	ReportOrigin,
} from '../../core/schemas/components/report-metadata.schema';
import {
	ReportTombstone,
	ReportTombstoneModel,
} from '../../core/schemas/report-tombstone.schema';
import { Report } from '../../core/schemas/reports.schema';
import { getReportKey, reportKeyToString } from '../../util/report-key.helper';
import {
	createReportMetadata,
	restoreReportMetadata,
} from '../../util/report-metadata.helper';

/**
 * Gives reports about to be inserted their identity. A report whose key was removed before
 * gets back the report_id, recording date and history of its tombstone; any other report
 * gets a new report_id.
 */
@Injectable()
export class ReportIdentityService {
	constructor(
		@InjectModel(ReportTombstone.name)
		private readonly tombstoneModel: ReportTombstoneModel,
	) {}

	/** Sets report_id and metadata on each report, overwriting whatever the submitter sent. */
	async assignIdentities(
		reports: Report[],
		origin: ReportOrigin,
		provenance?: Provenance,
	): Promise<void> {
		const now = new Date();
		const tombstones = await this.findTombstonesByKey(reports);
		for (const report of reports) {
			const tombstone = tombstones.get(reportKeyToString(report));
			if (tombstone) {
				report.report_id = tombstone.report_id;
				report.metadata = restoreReportMetadata(origin, provenance, tombstone, now);
			} else {
				report.report_id = randomUUID();
				report.metadata = createReportMetadata(origin, provenance, now);
			}
		}
	}

	/** Deletes the tombstones of restored reports, once these are stored again. */
	async deleteTombstonesOfRestored(insertedReports: Report[]): Promise<void> {
		const restoredIds = insertedReports
			.filter(isRestored)
			.map((report) => report.report_id);
		if (restoredIds.length === 0) {
			return;
		}
		await this.tombstoneModel.deleteMany({ report_id: { $in: restoredIds } });
	}

	private async findTombstonesByKey(
		reports: Report[],
	): Promise<Map<string, ReportTombstone>> {
		if (reports.length === 0) {
			return new Map(); // $or refuses an empty list
		}
		const tombstones = await this.tombstoneModel
			.find({ $or: reports.map(getReportKey) })
			.lean();
		return new Map(
			tombstones.map((tombstone) => [reportKeyToString(tombstone), tombstone]),
		);
	}
}

function isRestored(report: Report): boolean {
	const history = report.metadata?.history ?? [];
	return history[history.length - 1]?.type === ReportHistoryType.RESTORED;
}
