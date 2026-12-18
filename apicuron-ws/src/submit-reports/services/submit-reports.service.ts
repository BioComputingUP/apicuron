import {
	BadRequestException,
	ConflictException,
	HttpException,
	Injectable,
	InternalServerErrorException,
	Logger,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectModel } from '@nestjs/mongoose';
import { InsertManyResult } from 'mongoose';
import {
	Provenance,
	ReportOrigin,
} from '../../core/schemas/components/report-metadata.schema';
import { Report, ReportModel } from '../../core/schemas/reports.schema';
import { ReportRemovalService } from '../../core/services/report-removal.service';
import {
	getReportKey,
	REPORT_KEY_FIELDS,
	ReportKey,
} from '../../util/report-key.helper';
import { SubmitReportDto, SubmitReportsDto } from '../dto/submit-report.dto';
import {
	BulkSubmissionEvent,
	IManyReportsSubmittedEventPayload,
	IReportSubmittedEventPayload,
	ManyReportsSubmittedEvent,
	ReportSubmittedEvent,
} from '../events/events';

import { MongoBulkWriteError, MongoServerError } from 'mongodb';
import { PartnerResourcesService } from '../../resources/partner-resources/services/partner-resources.service';
import { ReportIdentityService } from './report-identity.service';
import { ReportValidatorService } from './report-validator.service';
import {
	DeleteAllCounts,
	DeleteAllDiff,
	getChangedResourceIds,
	StoredSubmittedReport,
} from './delete-all-diff';
/**
 * Names the fields of the unique report index, so the submitter can find the existing report.
 */
function describeReportKey(report?: Partial<Record<keyof Report, unknown>>) {
	if (!report) {
		return 'a report with the same resource_id, league, entity_uri, activity_term, curator_orcid and timestamp';
	}
	const timestamp =
		report.timestamp instanceof Date
			? report.timestamp.toISOString()
			: report.timestamp;
	return `a report with resource_id "${report.resource_id}", league "${report.league}", entity_uri "${report.entity_uri}", activity_term "${report.activity_term}", curator_orcid "${report.curator_orcid}" and timestamp "${timestamp}"`;
}

function describeDeletedReports(
	counts: Record<string, DeleteAllCounts>,
): DeletedReports {
	return Object.fromEntries(
		Object.entries(counts).map(([resource_id, resourceCounts]) => [
			resource_id,
			{ ...resourceCounts, deletedCount: resourceCounts.removed, acknowledged: true },
		]),
	);
}

function describeExistingReportId(report_id?: string) {
	return report_id ? ` as report_id "${report_id}"` : '';
}

// deletedCount and acknowledged keep the shape this response had when delete_all deleted everything
type DeletedReports = {
	[resource_id: string]: DeleteAllCounts & {
		deletedCount: number;
		acknowledged: boolean;
	};
};
type InsertManyReportsResult = Omit<InsertManyResult<Report>, 'insertedIds'> & {
	alreadyStoredCount: number;
	reports: Report[];
	deletedReports: DeletedReports;
	callback: () => void | Promise<void>;
};
type InsertReportResult = {
	report: Report;
	alreadyStored: boolean; // already stored for a resource listed in delete_all, so not inserted
	callback: () => void | Promise<void>;
};

type InsertOptions<def extends boolean = false> = { preventEvents: def };
type InsertReportOptions<def extends boolean> = {
	preventEvents: def;
	deleteAllDiff?: DeleteAllDiff;
};
@Injectable()
export class SubmitReportService {
	constructor(
		@InjectModel(Report.name) protected reportModel: ReportModel,
		protected eventEmitter: EventEmitter2,
		protected resourceService: PartnerResourcesService,
		protected reportValidator: ReportValidatorService,
		protected reportIdentity: ReportIdentityService,
		protected reportRemoval: ReportRemovalService,
	) {}

	logger = new Logger(SubmitReportService.name);

	/**
	 * Starts a delete_all run: reads the keys of the resources' stored submitted reports once,
	 * so each submitted report is either found already stored or inserted, and the stored reports
	 * not submitted again are removed at the end.
	 *
	 * @throws BadRequestException if one of the resources does not exist.
	 */
	async startDeleteAllDiff(resource_ids: string[]): Promise<DeleteAllDiff> {
		for (const resource_id of resource_ids) {
			if (!(await this.resourceService.get_resource(resource_id))) {
				throw new BadRequestException(
					`cannot replace the reports of resource_id "${resource_id}", the resource does not exist`,
				);
			}
		}
		const storedReports = await this.reportModel
			.find(
				{
					resource_id: { $in: resource_ids },
					'metadata.origin': ReportOrigin.SUBMISSION,
				},
				REPORT_KEY_FIELDS.join(' '),
			)
			.lean<StoredSubmittedReport[]>();
		return new DeleteAllDiff(resource_ids, storedReports, this.reportRemoval);
	}

	/**
	 * Runs the checks of insertReport (resource, league, activity term) without writing anything.
	 *
	 * @throws an error describing the first check that failed.
	 */
	async checkReport(submittedReport: SubmitReportDto): Promise<void> {
		await this.reportValidator.validateReport(submittedReport);
	}

	async insertReport(
		submittedReport: SubmitReportDto,
		options?: InsertReportOptions<true>,
		origin?: ReportOrigin,
		provenance?: Provenance,
	): Promise<InsertReportResult>;
	async insertReport(
		submittedReport: SubmitReportDto,
		options?: InsertReportOptions<false>,
		origin?: ReportOrigin,
		provenance?: Provenance,
	): Promise<Omit<InsertReportResult, 'callback'>>;
	async insertReport(
		submittedReport: SubmitReportDto,
		options: InsertReportOptions<boolean> = { preventEvents: false },
		origin: ReportOrigin = ReportOrigin.SUBMISSION,
		provenance?: Provenance,
	): Promise<InsertReportResult> {
		let validatedReport: Report | undefined; // known to the catch, to find the duplicate
		try {
			const { resource, user, term, report, league_data } =
				await this.reportValidator.validateReport(submittedReport);
			validatedReport = report;
			// checked after validation, which sets the league of the key
			if (options.deleteAllDiff?.markResubmittedIfStored(report)) {
				return { report, alreadyStored: true, callback: () => undefined };
			}
			await this.reportIdentity.assignIdentities([report], origin, provenance);
			await this.reportModel.create(report);
			await this.reportIdentity.deleteTombstonesOfRestored([report]);
			options.deleteAllDiff?.countInsertedReport(report);

			const emitEvent = async () => {
				const payload: IReportSubmittedEventPayload = {
					report: report,
					user,
					resource,
					term,
					league_data,
				};
				await this.eventEmitter.emitAsync(ReportSubmittedEvent, payload);
			};
			if (!options.preventEvents) {
				await emitEvent();
			}
			return { report, alreadyStored: false, callback: emitEvent };
		} catch (error) {
			if (error instanceof MongoServerError && error.code === 11000) {
				const existing_report_id =
					validatedReport && (await this.findReportIdByKey(validatedReport));
				const message = `Duplicate report: ${describeReportKey(
					error.keyValue,
				)} already exists${describeExistingReportId(existing_report_id)}`;
				this.logger.warn(message);
				throw new ConflictException({
					statusCode: 409,
					error: 'Conflict',
					message,
					existing_report_id,
				});
			}
			// a client error, such as an unknown resource, keeps its status
			if (error instanceof HttpException) {
				throw error;
			}
			this.logger.error(error.message, error.stack, 'insertReport');
			throw new Error(`Failed to save Report ${submittedReport}`);
		}
	}

	async insertReports(
		submission: SubmitReportsDto,
		options?: InsertOptions<true>,
	): Promise<InsertManyReportsResult>;
	async insertReports(
		submission: SubmitReportsDto,
		options?: InsertOptions,
	): Promise<Omit<InsertManyReportsResult, 'callback'>>;
	async insertReports(
		submission: SubmitReportsDto,
		options: InsertOptions<boolean> = {
			preventEvents: false,
		},
	): Promise<
		InsertManyReportsResult | Omit<InsertManyReportsResult, 'callback'>
	> {
		let deleteAllDiff: DeleteAllDiff | undefined;
		let submissionIndexesToInsert: number[] = []; // to name a duplicate by its index in the submission
		let reportsToInsert: Report[] = [];
		try {
			const validatedReports = await this.reportValidator.validateReports(
				submission.reports,
			);
			const submittedReports = validatedReports.map(({ report }) => report);

			if (submission.delete_all) {
				deleteAllDiff = await this.startDeleteAllDiff(submission.delete_all);
			}
			// a report already stored for a resource listed in delete_all is left as it is
			submissionIndexesToInsert = submittedReports.flatMap((report, index) =>
				deleteAllDiff?.markResubmittedIfStored(report) ? [] : [index],
			);
			reportsToInsert = submissionIndexesToInsert.map(
				(index) => submittedReports[index],
			);

			// every caller of insertReports submits reports
			await this.reportIdentity.assignIdentities(
				reportsToInsert,
				ReportOrigin.SUBMISSION,
			);
			const { insertedCount, acknowledged } = await this.reportModel.insertMany(
				reportsToInsert,
				{ rawResult: true },
			);
			await this.reportIdentity.deleteTombstonesOfRestored(reportsToInsert);
			reportsToInsert.forEach((report) =>
				deleteAllDiff?.countInsertedReport(report),
			);

			// removed last, so a failure above leaves extra reports and never loses one
			const deleteAllCounts =
				(await deleteAllDiff?.removeReportsNotResubmitted()) ?? {};

			const emitEvent = async () => {
				// a delete_all resource is recomputed whole, the other reports are applied one by one
				const reportsOfOtherResources = reportsToInsert.filter(
					(report) => !deleteAllDiff?.isDeleteAllResource(report.resource_id),
				);
				if (reportsOfOtherResources.length > 0) {
					await this.eventEmitter.emitAsync(ManyReportsSubmittedEvent, {
						reports: reportsOfOtherResources,
						users: validatedReports.map((r) => r?.user),
						resources: validatedReports.map((r) => r.resource),
						terms: validatedReports.map((r) => r.term),
					} as IManyReportsSubmittedEventPayload);
				}
				const changedResourceIds = getChangedResourceIds(deleteAllCounts);
				if (changedResourceIds.length > 0) {
					await this.eventEmitter.emitAsync(
						BulkSubmissionEvent.name,
						new BulkSubmissionEvent(changedResourceIds),
					);
				}
			};

			const resultBase = {
				insertedCount,
				alreadyStoredCount: submittedReports.length - reportsToInsert.length,
				acknowledged,
				reports: reportsToInsert,
				deletedReports: describeDeletedReports(deleteAllCounts),
			};

			if (!options.preventEvents) {
				await emitEvent();
				return resultBase;
			} else {
				return {
					...resultBase,
					callback: emitEvent,
				};
			}
		} catch (err) {
			if (!err || !(err instanceof Error)) {
				this.logger.error(
					`An unknown error occurred during report insertion`,
					err,
				);
			}
			if (err instanceof MongoServerError && err.code === 11000) {
				// insertMany is ordered, the reports preceding the duplicate are inserted
				const insertedCount =
					err instanceof MongoBulkWriteError ? err.insertedCount : 0;
				const writeErrors =
					err instanceof MongoBulkWriteError ? [err.writeErrors].flat() : [];
				await this.reportIdentity.deleteTombstonesOfRestored(
					reportsToInsert.slice(0, insertedCount),
				);
				const failedInsertIndex: number | undefined = writeErrors[0]?.index;
				const duplicate =
					failedInsertIndex !== undefined
						? reportsToInsert[failedInsertIndex]
						: undefined;
				const duplicateIndex =
					failedInsertIndex !== undefined
						? submissionIndexesToInsert[failedInsertIndex]
						: undefined;
				const existing_report_id =
					duplicate && (await this.findReportIdByKey(duplicate));
				const message =
					`Duplicate report${
						duplicateIndex !== undefined ? ` at index ${duplicateIndex}` : ''
					}: ${describeReportKey(duplicate)} already exists${describeExistingReportId(
						existing_report_id,
					)}. ${insertedCount} report(s) preceding it were inserted` +
					(deleteAllDiff ? ', and delete_all removed nothing' : '');
				this.logger.warn(`Duplicate report insertion attempt, ${message}`);
				throw new ConflictException({
					statusCode: 409,
					error: 'Conflict',
					message,
					insertedCount,
					existing_report_id,
				});
			}
			if (err instanceof HttpException) {
				throw err;
			}

			this.logger.error(err.message, err.stack, err.name);

			throw new InternalServerErrorException(
				'An internal error occured when submitting the reports',
			);
		}
	}

	/** The report_id of the stored report with this key, so a duplicate can point to it. */
	private async findReportIdByKey(key: ReportKey): Promise<string | undefined> {
		const existing = await this.reportModel
			.findOne(getReportKey(key), { report_id: 1 })
			.lean();
		return existing?.report_id;
	}
}
