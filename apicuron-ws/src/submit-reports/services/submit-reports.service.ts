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
import { DeleteResult } from 'mongodb';
import { InsertManyResult } from 'mongoose';
import {
	Provenance,
	ReportOrigin,
} from '../../core/schemas/components/report-metadata.schema';
import { Report, ReportModel } from '../../core/schemas/reports.schema';
import { getReportKey, ReportKey } from '../../util/report-key.helper';
import { SubmitReportDto, SubmitReportsDto } from '../dto/submit-report.dto';
import {
	AllResourceReportsDeletedEvent,
	IAllResourceReportsDeletedEventPayload,
	IManyReportsSubmittedEventPayload,
	IReportSubmittedEventPayload,
	ManyReportsSubmittedEvent,
	ReportSubmittedEvent,
} from '../events/events';

import { MongoBulkWriteError, MongoServerError } from 'mongodb';
import { PartnerResourcesService } from '../../resources/partner-resources/services/partner-resources.service';
import { ReportIdentityService } from './report-identity.service';
import { ReportValidatorService } from './report-validator.service';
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

function describeExistingReportId(report_id?: string) {
	return report_id ? ` as report_id "${report_id}"` : '';
}

type InsertManyReportsResult = Omit<InsertManyResult<Report>, 'insertedIds'> & {
	reports: Report[];
	deletedReports: { [keyof: string]: DeleteResult };
	callback: () => void | Promise<void>;
};
type InsertReportResult = {
	report: Report;
	callback: () => void | Promise<void>;
};

type InsertOptions<def extends boolean = false> = { preventEvents: def };
@Injectable()
export class SubmitReportService {
	constructor(
		@InjectModel(Report.name) protected reportModel: ReportModel,
		protected eventEmitter: EventEmitter2,
		protected resourceService: PartnerResourcesService,
		protected reportValidator: ReportValidatorService,
		protected reportIdentity: ReportIdentityService,
	) {}

	logger = new Logger(SubmitReportService.name);

	async deleteAllManyResourcesReports(
		resource_ids: string[],
	): Promise<{ [key: string]: DeleteResult }> {
		// validate that all resource_ids are valid

		// delete all the reports of all resources in order
		const deleteResponses: DeleteResult[] = [];
		for (const [index, resource_id] of resource_ids.entries()) {
			try {
				const deleteResponse = await this.deleteAllResourceReports(resource_id);
				deleteResponses.push(deleteResponse);
			} catch (err) {
				if (err instanceof BadRequestException) {
					throw new BadRequestException(
						`Error deleteing resource_id at index:${index}: ${err.message}`,
					);
				}
			}
		}

		// await for all promises in order
		// Create an object where each key is a resource id and the value is the response object;
		return resource_ids.reduce((prev, curr, index) => {
			prev[curr] = deleteResponses[index];
			return prev;
		}, {});
	}

	/**
	 * Deletes all resource reports for a given resource ID.
	 *
	 * @param resource_id - The ID of the resource.
	 * @returns A promise that resolves to a DeleteResult object containing the number of deleted documents and an acknowledgement flag.
	 * @throws BadRequestException if the resource with the given ID does not exist.
	 */
	async deleteAllResourceReports(resource_id: string): Promise<DeleteResult> {
		const resource = await this.resourceService.get_resource(resource_id);
		if (!resource) {
			throw new BadRequestException(
				`cannot delete reports for resource_id "${resource_id}", the resource does not exist`,
			);
		}

		const { deletedCount, acknowledged } = await this.reportModel.deleteMany({
			resource_id,
		});
		await this.eventEmitter.emitAsync(AllResourceReportsDeletedEvent, {
			resource_id,
		} as IAllResourceReportsDeletedEventPayload);
		return { deletedCount, acknowledged };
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
		options?: { preventEvents: true },
		origin?: ReportOrigin,
		provenance?: Provenance,
	): Promise<InsertReportResult>;
	async insertReport(
		submittedReport: SubmitReportDto,
		options?: { preventEvents: false },
		origin?: ReportOrigin,
		provenance?: Provenance,
	): Promise<Omit<InsertReportResult, 'callback'>>;
	async insertReport(
		submittedReport: SubmitReportDto,
		options: { preventEvents: boolean } = { preventEvents: false },
		origin: ReportOrigin = ReportOrigin.SUBMISSION,
		provenance?: Provenance,
	): Promise<InsertReportResult> {
		let validatedReport: Report | undefined; // known to the catch, to find the duplicate
		try {
			const { resource, user, term, report, league_data } =
				await this.reportValidator.validateReport(submittedReport);
			validatedReport = report;
			await this.reportIdentity.assignIdentities([report], origin, provenance);
			await this.reportModel.create(report);
			await this.reportIdentity.deleteTombstonesOfRestored([report]);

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
			return { report, callback: emitEvent };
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
			if (error instanceof BadRequestException) {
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
		let deleteResponses: { [key: string]: DeleteResult } = {};
		let reportDocuments: Report[] = [];
		try {
			const validatedReports = await this.reportValidator.validateReports(
				submission.reports,
			);

			if (submission.delete_all) {
				deleteResponses = await this.deleteAllManyResourcesReports(
					submission.delete_all,
				);
			}

			// every caller of insertReports submits reports
			reportDocuments = validatedReports.map(({ report }) => report);
			await this.reportIdentity.assignIdentities(
				reportDocuments,
				ReportOrigin.SUBMISSION,
			);

			const { insertedCount, acknowledged } = await this.reportModel.insertMany(
				reportDocuments,
				{ rawResult: true },
			);
			await this.reportIdentity.deleteTombstonesOfRestored(reportDocuments);
			const emitEvent = async () => {
				await this.eventEmitter.emitAsync(ManyReportsSubmittedEvent, {
					reports: reportDocuments,
					users: validatedReports.map((r) => r?.user),
					resources: validatedReports.map((r) => r.resource),
					terms: validatedReports.map((r) => r.term),
				} as IManyReportsSubmittedEventPayload);
			};

			const resultBase = {
				insertedCount,
				acknowledged,
				reports: reportDocuments,
				deletedReports: deleteResponses,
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
				const duplicateIndex = writeErrors[0]?.index;
				await this.reportIdentity.deleteTombstonesOfRestored(
					reportDocuments.slice(0, insertedCount),
				);
				const duplicate = reportDocuments[duplicateIndex];
				const existing_report_id =
					duplicate && (await this.findReportIdByKey(duplicate));
				const deletedCount = Object.values(deleteResponses).reduce(
					(total, response) => total + (response?.deletedCount ?? 0),
					0,
				);
				const message =
					`Duplicate report${
						duplicateIndex !== undefined ? ` at index ${duplicateIndex}` : ''
					}: ${describeReportKey(duplicate)} already exists${describeExistingReportId(
						existing_report_id,
					)}. ${insertedCount} report(s) preceding it were inserted` +
					(deletedCount > 0
						? `, and the ${deletedCount} report(s) removed by delete_all are not restored`
						: '');
				this.logger.warn(`Duplicate report insertion attempt, ${message}`);
				throw new ConflictException({
					statusCode: 409,
					error: 'Conflict',
					message,
					insertedCount,
					deletedReports: deleteResponses,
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
