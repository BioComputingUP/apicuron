import { Module } from '@nestjs/common';
import { CoreApicuronModule } from 'src/core/core.module';
import { PendingReportsRepository } from './repository/pending-report.repository';
import { PendingReportsService } from './services/pending-reports.service';
import { ReconcilationService } from './services/reconciliation.service';
import { SubmitReportModule } from 'src/submit-reports/submit-reports.module';
import { PendingReportsController } from './controllers/pending-reports.controller';

@Module({
	imports: [CoreApicuronModule, SubmitReportModule],
	controllers: [PendingReportsController],
	providers: [
		PendingReportsService,
		PendingReportsRepository,
		ReconcilationService,
	],
	exports: [PendingReportsService],
})
export class PendingReportsModule {}
