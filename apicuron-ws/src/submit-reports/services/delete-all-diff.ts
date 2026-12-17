import { Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { ReportRemovalService } from '../../core/services/report-removal.service';
import { ReportKey, reportKeyToString } from '../../util/report-key.helper';

export type DeleteAllCounts = {
	alreadyStored: number;
	inserted: number;
	removed: number;
};
export type StoredSubmittedReport = ReportKey & { _id: Types.ObjectId };

/**
 * One delete_all run: the submission becomes the set of submitted reports of the listed resources.
 * Each submitted report goes through `markResubmittedIfStored` before it is inserted, and
 * `removeReportsNotResubmitted` runs once all are inserted, so a failure leaves extra reports and
 * never loses one. Only reports with origin "submission" are given to it, so reports derived from
 * contribution events are never removed.
 */
export class DeleteAllDiff {
	private readonly logger = new Logger(DeleteAllDiff.name);
	private readonly storedReportsByKey: Map<string, StoredSubmittedReport>;
	private readonly resubmittedKeys = new Set<string>();
	private readonly insertedCountByResource = new Map<string, number>();

	constructor(
		readonly deleteAllResourceIds: string[],
		storedReports: StoredSubmittedReport[],
		private readonly reportRemoval: ReportRemovalService,
	) {
		this.storedReportsByKey = new Map(
			storedReports.map((report) => [reportKeyToString(report), report]),
		);
	}

	isDeleteAllResource(resource_id: string): boolean {
		return this.deleteAllResourceIds.includes(resource_id);
	}

	/**
	 * Returns whether a report with this key is already stored. If it is, it is marked as
	 * resubmitted, so it is not removed, and the caller must not insert it again.
	 */
	markResubmittedIfStored(report: ReportKey): boolean {
		const key = reportKeyToString(report);
		if (!this.storedReportsByKey.has(key)) {
			return false;
		}
		this.resubmittedKeys.add(key);
		return true;
	}

	countInsertedReport(report: { resource_id: string }): void {
		if (this.isDeleteAllResource(report.resource_id)) {
			const inserted = this.insertedCountByResource.get(report.resource_id) ?? 0;
			this.insertedCountByResource.set(report.resource_id, inserted + 1);
		}
	}

	/** Removes the stored reports that were not submitted again, then logs the counts of each resource. */
	async removeReportsNotResubmitted(): Promise<Record<string, DeleteAllCounts>> {
		const counts: Record<string, DeleteAllCounts> = {};
		for (const resource_id of this.deleteAllResourceIds) {
			const storedOfResource = [...this.storedReportsByKey.entries()].filter(
				([, report]) => report.resource_id === resource_id,
			);
			const notResubmittedIds = storedOfResource
				.filter(([key]) => !this.resubmittedKeys.has(key))
				.map(([, report]) => report._id);
			const removed =
				notResubmittedIds.length > 0
					? await this.reportRemoval.removeReports({
							_id: { $in: notResubmittedIds },
					  })
					: 0;
			counts[resource_id] = {
				alreadyStored: storedOfResource.length - notResubmittedIds.length,
				inserted: this.insertedCountByResource.get(resource_id) ?? 0,
				removed,
			};
			const { alreadyStored, inserted } = counts[resource_id];
			this.logger.log(
				`delete_all of ${resource_id}: ${alreadyStored} already stored, ${inserted} inserted, ${removed} removed report(s)`,
			);
		}
		return counts;
	}
}

/** The resources whose reports changed, so their aggregates need recomputing. */
export function getChangedResourceIds(
	counts: Record<string, DeleteAllCounts>,
): string[] {
	return Object.entries(counts)
		.filter(([, { inserted, removed }]) => inserted + removed > 0)
		.map(([resource_id]) => resource_id);
}
