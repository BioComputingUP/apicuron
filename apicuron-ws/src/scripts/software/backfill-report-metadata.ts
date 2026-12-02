import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { AppModule } from 'src/app.module';
import { Report, ReportModel } from 'src/core/schemas/reports.schema';

// Usage: node dist/scripts/software/backfill-report-metadata.js [--apply]
// Sets metadata.recorded_at on every report without metadata, from the creation time of its _id.
// Without --apply it only counts those reports.

const withoutMetadata = { metadata: { $exists: false } };

async function backfillRecordedAt(reports: ReportModel, apply: boolean): Promise<number> {
	if (!apply) {
		return reports.countDocuments(withoutMetadata);
	}
	const { modifiedCount } = await reports.updateMany(withoutMetadata, [
		{ $set: { 'metadata.recorded_at': { $toDate: '$_id' } } },
	]);
	return modifiedCount;
}

async function bootstrap() {
	const logger = new Logger('BackfillReportMetadata');
	const apply = process.argv.slice(2).includes('--apply');

	const app = await NestFactory.createApplicationContext(AppModule);
	try {
		const count = await backfillRecordedAt(app.get(getModelToken(Report.name)), apply);
		logger.log(apply ? `recorded_at set on ${count} reports` : `${count} reports without metadata (dry run, use --apply to write)`);
	} finally {
		await app.close();
	}
}

void bootstrap();
