import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { ContributorIdentifierType, EventOutputKind, EventOutputStatus } from 'src/core/enums';
import { PendingReportsService } from '../../pending_reports/services/pending-reports.service';
import { SubmitReportService } from '../../submit-reports/services/submit-reports.service';
import { ReportOrigin } from 'src/core/schemas/components/report-metadata.schema';
import { SourceSystem } from 'src/core/schemas/components/resource-source.schema';
import { ContributionEvent, ContributionEventOutput } from '../entities/contribution-event.entity';
import { GithubIdentityRepository } from '../identity/github-identity.repository';
import {
	GITHUB_PR_MERGED_TYPE,
	INTERPRETER_VERSION,
	IntendedReport,
	InterpretationError,
	interpretMergedPullRequest,
} from '../interpretation/github-pr.interpreter';
import { ContributionEventsRepository } from '../repository/contribution-events.repository';
import { PolicyStore } from '../repository/policy.store';

@Injectable()
export class ContributionEventProcessor {
	private readonly logger = new Logger(ContributionEventProcessor.name);

	constructor(
		private readonly events: ContributionEventsRepository,
		private readonly identity: GithubIdentityRepository,
		private readonly submitReportService: SubmitReportService,
		private readonly pendingReportsService: PendingReportsService,
		private readonly policyStore: PolicyStore,
	) {}

	/** Processes events one after another (used for batches). */
	async processSequentially(eventIds: string[]): Promise<void> {
		for (const id of eventIds) {
			await this.process(id);
		}
	}

	/** Processes one stored event. Never throws: every outcome is recorded on the event. */
	async process(eventId: string): Promise<void> {
		try {
            // verify data
			const event = await this.events.findById(eventId);
			if (!event) {
				this.logger.error(`Event ${eventId} not found`);
				return;
			}
            // decide which interpreter function and run it. TODO: this should probably be a registry of interpreters once more added
			if (event.type !== GITHUB_PR_MERGED_TYPE) {
				throw new InterpretationError(`No interpreter for event type "${event.type}"`);
			}
			const { policy } = await this.policyStore.getEffective(event.resource_id);
			const intended = interpretMergedPullRequest(event.payload, policy);


            // Insert the intended report to a report or pending report
			const outputs: ContributionEventOutput[] = [];
			for (const report of intended) {
				outputs.push(await this.apply(report, event));
			}
            // register failures and successes
			const failed = outputs.filter((o) => o.status === EventOutputStatus.FAILED).length;
			if (failed > 0) {
				await this.events.markFailed(eventId, `${failed} output(s) failed`, outputs, INTERPRETER_VERSION);
			} else {
				await this.events.markProcessed(eventId, INTERPRETER_VERSION, outputs);
			}
		} catch (error) {
			this.logger.error(`Processing event ${eventId} failed: ${error instanceof Error ? error.message : error}`);
			await this.events.markFailed(eventId, error).catch((e) =>
				this.logger.error(`Could not mark event ${eventId} as failed: ${e}`),
			);
		}
	}

	/** Submits one intended report, or stores it as pending if the contributor is unknown. */
	private async apply(report: IntendedReport, event: ContributionEvent): Promise<ContributionEventOutput> {
		const resourceId = event.resource_id;
		const provenance = {
			source: event.source,
			event_id: event.event_id,
			interpreter_version: INTERPRETER_VERSION,
			account: { system: SourceSystem.GITHUB, id: report.github_id },
		};
		let output: ContributionEventOutput = {
			kind: EventOutputKind.PENDING,
			activity_term: report.activity_term,
			contributor_identifier: report.github_id,
			contributor_identifier_type: ContributorIdentifierType.GITHUB,
			contributor_github_id: report.github_id,
			...(report.type_source && { type_source: report.type_source }),
			status: EventOutputStatus.CREATED,
		};

		try {
			const orcid = await this.identity.findOrcidByGithubId(report.github_id);

			if (orcid) {
				output = {
					...output,
					kind: EventOutputKind.REPORT,
					contributor_identifier: orcid,
					contributor_identifier_type: ContributorIdentifierType.ORCID,
				};
				await this.submitReportService.insertReport({
					activity_term: report.activity_term,
					curator_orcid: orcid,
					entity_uri: report.entity_uri,
					resource_id: resourceId,
					timestamp: report.timestamp,
					league: 'default',
				}, undefined, ReportOrigin.INTERPRETATION, provenance);
			} else {
				await this.pendingReportsService.createPendingReport({
					resource_id: resourceId,
					contributor_identifier: report.github_id,
					contributor_identifier_type: ContributorIdentifierType.GITHUB,
					contributor_login: report.github_login,
					activity_term: report.activity_term,
					entity_uri: report.entity_uri,
					timestamp: report.timestamp,
					origin: ReportOrigin.INTERPRETATION,
					provenance,
				});
			}
			return output;
		} catch (error) {
			if (error instanceof ConflictException) {
				return { ...output, status: EventOutputStatus.ALREADY_EXISTED };
			}
			return {
				...output,
				status: EventOutputStatus.FAILED,
				error: error instanceof Error ? error.message : String(error),
			};
		}
	}
}