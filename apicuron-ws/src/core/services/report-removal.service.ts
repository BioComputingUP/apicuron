import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'crypto';
import { FilterQuery, LeanDocument, Types } from 'mongoose';
import { getReportKey } from '../../util/report-key.helper';
import { ReportHistoryType } from '../schemas/components/report-metadata.schema';
import {
	ReportTombstone,
	ReportTombstoneModel,
} from '../schemas/report-tombstone.schema';
import { Report, ReportModel } from '../schemas/reports.schema';

type StoredReport = LeanDocument<Report> & { _id: Types.ObjectId };

const BATCH_SIZE = 1000;
// what a tombstone needs; the embedded user, term and resource copies are not read
const TOMBSTONE_FIELDS = {
	report_id: 1,
	resource_id: 1,
	league: 1,
	entity_uri: 1,
	activity_term: 1,
	curator_orcid: 1,
	timestamp: 1,
	'metadata.recorded_at': 1,
	'metadata.history': 1,
};

/**
 * The only way reports are deleted: each removed report leaves a tombstone, so its report page
 * says it was removed and a resubmission of the same key gets its report_id back.
 */
@Injectable()
export class ReportRemovalService {
	constructor(
		@InjectModel(Report.name) private readonly reportModel: ReportModel,
		@InjectModel(ReportTombstone.name)
		private readonly tombstoneModel: ReportTombstoneModel,
	) {}

	/**
	 * Removes the reports matching the filter, in batches so a large term or league
	 * is never loaded at once. Returns how many reports were removed.
	 */
	async removeReports(filter: FilterQuery<Report>): Promise<number> {
		const removed_at = new Date();
		let removedCount = 0;
		let batch: StoredReport[] = [];
		for await (const report of this.reportModel
			.find(filter, TOMBSTONE_FIELDS)
			.lean()
			.cursor()) {
			batch.push(report);
			if (batch.length === BATCH_SIZE) {
				removedCount += await this.removeBatch(batch, removed_at);
				batch = [];
			}
		}
		if (batch.length > 0) {
			removedCount += await this.removeBatch(batch, removed_at);
		}
		return removedCount;
	}

	/** Writes the tombstones first and deletes the reports second, so a failure never loses a report. */
	private async removeBatch(
		reports: StoredReport[],
		removed_at: Date,
	): Promise<number> {
		await this.writeTombstones(reports, removed_at);
		const { deletedCount } = await this.reportModel.deleteMany({
			_id: { $in: reports.map((report) => report._id) },
		});
		return deletedCount;
	}

	/**
	 * Builds each tombstone from its report and replaces any tombstone left for the key,
	 * so running a removal twice gives the same tombstone.
	 */
	private async writeTombstones(
		reports: StoredReport[],
		removed_at: Date,
	): Promise<void> {
		await this.tombstoneModel.bulkWrite(
			reports.map((report) => ({
				replaceOne: {
					filter: getReportKey(report),
					replacement: buildTombstone(report, removed_at),
					upsert: true,
				},
			})),
		);
	}
}

function buildTombstone(
	report: StoredReport,
	removed_at: Date,
): ReportTombstone {
	const recorded_at = report.metadata?.recorded_at ?? removed_at;
	// reports stored before the report_id migration get their identity here
	const history = report.metadata?.history ?? [
		{ type: ReportHistoryType.CREATED, at: recorded_at },
	];
	return {
		...getReportKey(report),
		report_id: report.report_id ?? randomUUID(),
		recorded_at,
		removed_at,
		history: [...history, { type: ReportHistoryType.REMOVED, at: removed_at }],
	};
}
