import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { AppModule } from 'src/app.module';
import { ReportOrigin } from 'src/core/schemas/components/report-metadata.schema';
import { Report, ReportModel } from 'src/core/schemas/reports.schema';

// Usage: node dist/scripts/software/backfill-report-metadata.js [--apply]

const INTERPRETATION_RESOURCES = ['disprot-software', 'madgraph', 'bip'];

async function bootstrap() {
	const logger = new Logger('BackfillReportMetadata');
	const apply = process.argv.slice(2).includes('--apply');
	const now = new Date();

	const app = await NestFactory.createApplicationContext(AppModule);
	const reports: ReportModel = app.get(getModelToken(Report.name));

	const update = async (filter: object, set: object) => {
		if (!apply) return reports.countDocuments(filter);
		const { modifiedCount } = await reports.updateMany(filter, [
			{ $set: { ...set, 'metadata.backfilled_at': now } },
		]);
		return modifiedCount;
	};

	try {
		const recordedAt = await update(
			{ 'metadata.recorded_at': { $exists: false } },
			{ 'metadata.recorded_at': { $toDate: '$_id' } },
		);
		const interpretation = await update(
			{ 'metadata.origin': { $exists: false }, resource_id: { $in: INTERPRETATION_RESOURCES } },
			{ 'metadata.origin': ReportOrigin.INTERPRETATION },
		);
		const submission = await update(
			{ 'metadata.origin': { $exists: false }, resource_id: { $nin: INTERPRETATION_RESOURCES } },
			{ 'metadata.origin': ReportOrigin.SUBMISSION },
		);

		logger.log(`recorded_at: ${recordedAt} reports`);
		logger.log(`origin interpretation: ${interpretation} reports, submission: ${submission} reports`);
	} finally {
		await app.close();
	}
}

void bootstrap();
