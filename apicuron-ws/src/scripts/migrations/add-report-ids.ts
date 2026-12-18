import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { randomUUID } from 'crypto';
import { AppModule } from 'src/app.module';
import { ReportHistoryType } from 'src/core/schemas/components/report-metadata.schema';
import { FilterQuery, Types } from 'mongoose';
import { Report, ReportModel } from 'src/core/schemas/reports.schema';

// Usage: node dist/scripts/migrations/add-report-ids.js [--apply]
// Gives reports stored before report_id existed a report_id and a history starting at their recording date.

const BATCH_SIZE = 1000;

async function bootstrap() {
	const logger = new Logger('AddReportIds');
	const apply = process.argv.slice(2).includes('--apply');

	const app = await NestFactory.createApplicationContext(AppModule);
	const reports: ReportModel = app.get(getModelToken(Report.name));

	const withoutReportId = { report_id: { $exists: false } };
	const withoutHistory = { 'metadata.history': { $exists: false } };

	try {
		const reportIds = apply
			? await setReportIds(reports, withoutReportId)
			: await reports.countDocuments(withoutReportId);

		// the same for every report, so one update can write it from each report's own recorded_at
		const histories = apply
			? (
					await reports.updateMany(withoutHistory, [
						{
							$set: {
								'metadata.history': [
									{ type: ReportHistoryType.CREATED, at: '$metadata.recorded_at' },
								],
							},
						},
					])
			  ).modifiedCount
			: await reports.countDocuments(withoutHistory);

		const verb = apply ? 'set' : 'to set (dry run, pass --apply to write)';
		logger.log(`report_id ${verb}: ${reportIds} reports`);
		logger.log(`history ${verb}: ${histories} reports`);
	} finally {
		await app.close();
	}
}

/**
 * Gives each report without one its own random report_id. A single update cannot do it,
 * as every report needs a different value, so the reports are updated in batches.
 */
async function setReportIds(
	reports: ReportModel,
	filter: FilterQuery<Report>,
): Promise<number> {
	let updated = 0;
	let batch: Types.ObjectId[] = [];
	const writeBatch = async () => {
		const { modifiedCount } = await reports.bulkWrite(
			batch.map((_id) => ({
				updateOne: {
					filter: { _id, ...filter }, // skips a report that got its id meanwhile
					update: { $set: { report_id: randomUUID() } },
				},
			})),
		);
		updated += modifiedCount;
		batch = [];
	};

	for await (const { _id } of reports.find(filter, { _id: 1 }).lean().cursor()) {
		batch.push(_id);
		if (batch.length === BATCH_SIZE) {
			await writeBatch();
		}
	}
	if (batch.length > 0) {
		await writeBatch();
	}
	return updated;
}

void bootstrap();
