import { BadRequestException } from '@nestjs/common';
import {
	SubmitReportDto,
	SubmitReportsDto,
} from '../../submit-reports/dto/submit-report.dto';

import { EventEmitter2 } from '@nestjs/event-emitter';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { createReadStream, readFileSync } from 'fs';
import { partition } from 'lodash';
import { MongoBulkWriteError } from 'mongodb';
import { Command, Option } from 'nest-commander';
import { chain, Stream } from 'stream-chain';
import { parser } from 'stream-json';
import { filter } from 'stream-json/filters/Filter';
import { pick } from 'stream-json/filters/Pick';
import * as StreamArray from 'stream-json/streamers/StreamArray';
import * as StreamObject from 'stream-json/streamers/StreamObject';
import { UserRepository } from '../../core/repositories/user.repository';
import { UserDocument } from '../../core/schemas/user.schema';
import { NotificationsService } from '../../notifications/notifications.service';
import { BulkSubmissionEvent } from '../../submit-reports/events/events';
import { SubmitReportService } from '../../submit-reports/services/submit-reports.service';
import {
	DeleteAllDiff,
	getChangedResourceIds,
} from '../../submit-reports/services/delete-all-diff';
import { Task } from '../interfaces/task.abstract';

export type ValidatedReport = {
	report: SubmitReportDto;
	errors: ValidationError[];
};
export type SubmissionProcessingReport = {
	errors: ValidationError[];
	success_count: number;
	total_report_count: number;
	resource_ids: string[];
	file_read_error?: string;
};
export interface SubmitBulkTaskArgs {
	file: string;
	orcid_id: string;
	delete_existing: string[];
}
@Command({
	name: 'submit-bulk',
	description: 'Submit many reports in bulk',
})
export class SubmitBulkTask extends Task {
	constructor(
		// protected reportService: ReportsService,
		protected userModel: UserRepository,
		protected notificationsService: NotificationsService,
		protected eventEmitter: EventEmitter2,
		protected submitReports: SubmitReportService,
	) {
		super();
	}
	@Option({
		name: 'file',
		flags: '-f, --file <file>',
		description: 'JSON file containing the reports',
		required: true,
	})
	parseFile(val: string) {
		return val;
	}
	@Option({
		name: 'orcid_id',
		flags: '-o, --orcid_id <orcid_id>',
		description: 'ORCID ID of the user submitting the reports',
		required: true,
	})
	parseOrcid(val: string) {
		return val;
	}

	@Option({
		name: 'delete_existing',
		flags: '-d, --delete_existing <delete_existing...>',
		description:
			'A list of Resource Ids where the database manager specifies which resources he wishes to delete all the previous reports (effectively resubmitting everything through this bulk update). The resources are separated by spaces',
		required: false,
	})
	parseDeleteExisting(val: string, acc: string[] = []): string[] {
		acc.push(val);
		return acc;
	}

	public async run(extraArgs: string[], task_args: SubmitBulkTaskArgs) {
		const { file, orcid_id, delete_existing } = task_args;
		this.logger.log(
			`Running submit in bulk task with arguments: ${JSON.stringify(
				task_args,
				null,
				2,
			)}`,
		);
		if (delete_existing && delete_existing.length > 0) {
			this.logger.log(
				`User specified resources ${delete_existing} to be deleted before proceeding`,
			);

			const canDelete = await this.can_delete_existing(
				file,
				orcid_id,
				delete_existing,
			);
			if (!canDelete) {
				return;
			}
			const deleteAllDiff = await this.submitReports.startDeleteAllDiff(
				delete_existing,
			);
			return await this.main(file, orcid_id, deleteAllDiff);
		}
		// const fileStats = statSync(file);
		// if (fileStats.size > 1024 * 50 /* size in bytes */) {
		return await this.main(file, orcid_id);
		// }
		// return await this.unbuffered_submission(file, orcid_id);
	}

	/**
	 * Checks the whole file without writing anything, as the deletion cannot be undone.
	 * Every report has to be valid and each deleted resource has to be resubmitted,
	 * otherwise the submitter is notified and nothing should be deleted.
	 */
	private async can_delete_existing(
		file: string,
		submitter_orcid: string,
		delete_existing: string[],
	): Promise<boolean> {
		const problems: string[] = [];
		const submitted_resources = new Set<string>();
		let index = 0;

		try {
			const defaultReport = await this.parse_default_report(file);
			const user = await this.userModel.findOne({
				orcid_id: submitter_orcid,
			});
			if (!user) {
				throw new Error(
					`User with the ORCID ID ${submitter_orcid} does not exist`,
				);
			}

			const reportStream = this.build_report_stream(
				file,
				defaultReport,
				user,
			) as unknown as AsyncIterable<ValidatedReport>;
			for await (const { report, errors } of reportStream) {
				const reportErrors = errors.flatMap((error) =>
					Object.values(error.constraints ?? {}),
				);
				if (reportErrors.length === 0) {
					try {
						await this.submitReports.checkReport(report);
					} catch (e) {
						reportErrors.push(e.message);
					}
				}

				if (reportErrors.length > 0) {
					problems.push(`reports.${index}: ${reportErrors.join('; ')}`);
				} else {
					submitted_resources.add(report.resource_id);
				}
				index++;
			}
		} catch (e) {
			this.logger.error(`Error checking file ${file}: ${e.message}`);
			problems.push(`The file could not be processed: ${e.message}`);
		}

		if (problems.length === 0) {
			for (const resource_id of delete_existing) {
				if (!submitted_resources.has(resource_id)) {
					problems.push(`The file contains no reports for ${resource_id}`);
				}
			}
		}

		if (problems.length === 0) {
			return true;
		}

		const maxListed = 50;
		const notListed = problems.length - maxListed;
		await this.notificationsService.create_user_notification(
			'Submission Failed',
			[
				`No reports were deleted or submitted. Found ${problems.length} problem(s), fix them and submit the file again:`,
				...problems.slice(0, maxListed),
				...(notListed > 0 ? [`...and ${notListed} more`] : []),
			].join('\n'),
			submitter_orcid,
		);
		return false;
	}

	public async unbuffered_submission(file: string, submitter_orcid: string) {
		const user = await this.userModel.findOne({ orcid_id: submitter_orcid });

		const rawData = await this.loadRawData(file, submitter_orcid);

		const reports = this.loadReportsArray(rawData);
		const defaultReport = this.loadDefaultReport(rawData);

		const reportProcessing$ = reports.map(
			async (reportEntry): Promise<ValidatedReport> => {
				const report = { ...defaultReport, ...reportEntry };
				report.timestamp = new Date(report.timestamp);
				const reportObj = plainToInstance(SubmitReportDto, report);

				const reportValidation: ValidatedReport = await this.validate_report(
					reportObj,
				);

				const priviledgeValidationErrors = this.check_submission_priviledge(
					user,
					report,
				);
				if (priviledgeValidationErrors) {
					reportValidation.errors.push(priviledgeValidationErrors);
				}
				return reportValidation;
			},
		);

		const processedReports = await Promise.allSettled(reportProcessing$);

		const sucessfullyProcessedReports = (
			processedReports.filter(
				(reportOutcome) => reportOutcome.status === 'fulfilled',
			) as PromiseFulfilledResult<ValidatedReport>[]
		).map((reportOutcome) => reportOutcome.value);

		const [validReports, invalidReports] = partition(
			sucessfullyProcessedReports,
			(validatedReport: ValidatedReport) => validatedReport.errors.length === 0,
		);

		this.logger.debug(`Processed ${processedReports.length} reports`);
		this.logger.debug(`${validReports.length} Valid to be inserted, reports`);
		this.logger.debug(`${invalidReports.length} Invalid, reports`);

		const affected_resource_ids = validReports
			.map((report) => report.report.resource_id)
			.reduce((acc, resource_id) => acc.add(resource_id), new Set<string>());

		const reportsToSave: SubmitReportDto[] = validReports.map(
			(validatedReport) => validatedReport.report,
		);

		const reportSubmission = plainToInstance(SubmitReportsDto, {
			reports: reportsToSave,
		});

		try {
			const insertResult = await this.submitReports.insertReports(
				reportSubmission,
			);

			const insertCount = insertResult.insertedCount ?? 0;
			this.logger.debug(`inserted ${insertCount} reports`);

			const successCount = validReports.length;
			const errors = invalidReports
				.map((outcome: ValidatedReport) => outcome.errors)
				.flat();
			const totalCount = processedReports.length;

			const notification_body = this.build_notification_body(
				errors,
				successCount,
				totalCount,
			);

			await this.notificationsService.create_user_notification(
				'Submission report',
				notification_body,
				submitter_orcid,
			);
			if (successCount > 0) {
				await this.eventEmitter.emitAsync(
					BulkSubmissionEvent.name,
					new BulkSubmissionEvent(Array.from(affected_resource_ids)),
				);
			}
		} catch (err: any) {
			if (err instanceof MongoBulkWriteError) {
				this.logger.error(err.message, err.stack, err.name);
				if (err.code === 11000) {
					this.notificationsService.create_user_notification(
						'Submission Failed',
						'Error inserting reports ,Duplicate Reports Error',
						submitter_orcid,
					);
					return;
				}
				this.notificationsService.create_user_notification(
					'Submission Failed',
					'Error inserting reports, Unknown Error Please contact us at info@apicuron.org for assistance',
					submitter_orcid,
				);
			}
			if (err instanceof BadRequestException) {
				this.notificationsService.create_user_notification(
					'Submission Failed',
					`Error inserting reports, Bad Reports ${err.message}`,
					submitter_orcid,
				);
			}
		}
	}

	private async loadRawData(filePath: string, submitter_orcid: string) {
		try {
			const rawData = readFileSync(filePath);
			const submission = JSON.parse(rawData.toString()); // Convert Buffer to string before parsing as JSON

			return submission;
		} catch (err: any) {
			if (err instanceof SyntaxError) {
				this.logger.error(
					`Error Parsing JSON file ${filePath} submitted by ${submitter_orcid}`,
				);
				this.logger.error(err.message, err.stack, err.name);
				await this.notificationsService.create_user_notification(
					'Submission Failed',
					`Error parsing submitted JSON file, invalid JSON`,
					submitter_orcid,
				);
				throw new Error('Error Parsing JSON File');
			}
			if (err instanceof Error) {
				this.logger.error(
					`JSON file not found or invalid: ${filePath} submitted by ${submitter_orcid}`,
				);
				this.logger.error(err.message, err.stack, err.name);

				await this.notificationsService.create_user_notification(
					'Submission Failed',
					`Internal Error occured, please contact us for assistance at info@apicuron.org`,
					submitter_orcid,
				);
				throw new Error('JSON file not found or invalid');
			}
			this.logger.error('Unknown Error occured');
			await this.notificationsService.create_user_notification(
				'Submission Failed',
				`Internal Error occured, please contact us for assistance at info@apicuron.org`,
				submitter_orcid,
			);
			throw new Error(err);
		}
	}

	private loadDefaultReport(data: any) {
		const defaultReportKeys = Object.keys(data).filter(
			(key: string) => key !== 'reports',
		);

		const result = {};
		for (const key of defaultReportKeys) {
			result[key] = data[key];
		}

		return result;
	}

	private loadReportsArray(data: any): any[] {
		const reports = data['reports'];

		if (reports instanceof Array) {
			return reports;
		}
		return [];
	}

	private async main(
		file: string,
		submitter_orcid: string,
		deleteAllDiff?: DeleteAllDiff,
	) {
		let reportStream: Stream;
		try {
			const defaultReport = await this.parse_default_report(file);
			const user = await this.userModel.findOne({
				orcid_id: submitter_orcid,
			});
			if (!user) {
				throw new Error(
					`User with the ORCID ID ${submitter_orcid} does not exist`,
				);
			}
			reportStream = this.build_report_stream(file, defaultReport, user);
		} catch (e) {
			await this.notificationsService.create_user_notification(
				'Submission Failed',
				`Error: ${e.message} `,
				submitter_orcid,
			);

			this.logger.error(`Error: ${e.message}`);
			return;
		}

		const {
			errors,
			success_count,
			total_report_count,
			resource_ids,
			file_read_error,
		} = await this.process_report_stream(reportStream, deleteAllDiff);

		// resources with inserted or removed reports, to recompute
		const changedResourceIds = new Set(resource_ids);
		// a stored report that failed here, or was not read, would look like not resubmitted
		const everyReportSucceeded = !file_read_error && errors.length === 0;
		if (deleteAllDiff && everyReportSucceeded) {
			const counts = await deleteAllDiff.removeReportsNotResubmitted();
			getChangedResourceIds(counts).forEach((id) => changedResourceIds.add(id));
		}

		this.logger.log(`Success count ${success_count}`);
		if (changedResourceIds.size > 0) {
			await this.eventEmitter.emitAsync(
				BulkSubmissionEvent.name,
				new BulkSubmissionEvent(Array.from(changedResourceIds)),
			);
		}

		const submissionSummary = this.build_notification_body(
			errors,
			success_count,
			total_report_count,
		);
		const notification_body =
			deleteAllDiff && !everyReportSucceeded
				? `No existing reports were removed, because some reports could not be submitted. Fix the problems below and submit the file again.\n${submissionSummary}`
				: submissionSummary;

		await this.notificationsService.create_user_notification(
			file_read_error ? 'Submission Failed' : 'Submission report',
			file_read_error
				? `The file could not be read completely: ${file_read_error}\n${notification_body}`
				: notification_body,
			submitter_orcid,
		);
	}

	/**
	 * Inserts the valid reports one at a time, so the counts are complete once it resolves.
	 * A report already stored for a resource listed in delete_all counts as a success
	 * but is not inserted again. When the file cannot be read until the end, the reports
	 * read so far are kept and the error is returned with the counts.
	 */
	private async process_report_stream(
		reportsStream: Stream,
		deleteAllDiff?: DeleteAllDiff,
	): Promise<SubmissionProcessingReport> {
		let error_report: ValidationError[] = [];
		let successful_reports_count = 0;
		let total_report_count = 0;
		let file_read_error: string | undefined;

		const affected_resource_ids = new Set<string>();
		try {
			for await (const {
				errors,
				report,
			} of reportsStream as unknown as AsyncIterable<ValidatedReport>) {
				total_report_count++;
				if (errors.length > 0) {
					error_report = error_report.concat(errors);
					continue;
				}
				try {
					const { alreadyStored } = await this.submitReports.insertReport(
						report,
						{ preventEvents: true, deleteAllDiff },
					);
					successful_reports_count += 1;
					if (!alreadyStored) {
						affected_resource_ids.add(report.resource_id);
					}
				} catch (e) {
					const message =
						e instanceof Error ? e.message : 'Error Inserting the report';
					this.logger.error(message);
					error_report.push({
						target: report,
						property: 'all',
						constraints: {
							InsertionError: message,
						},
					});
				}
			}
		} catch (e) {
			file_read_error = e instanceof Error ? e.message : String(e);
			this.logger.error(`Error reading the report stream: ${file_read_error}`);
		}

		return {
			errors: error_report,
			success_count: successful_reports_count,
			total_report_count,
			resource_ids: Array.from(affected_resource_ids),
			file_read_error,
		};
	}

	private build_notification_body(
		error_reports: ValidationError[],
		success_count: number,
		total_count: number,
	) {
		function error_report_to_text(report: any) {
			const constraints = Object.entries(report.constraints)
				.map(([name, err]) => {
					return `- ${name}: ${err}`;
				})
				.join('\n');

			const text = `
            For Report:\n${JSON.stringify(
							report.target,
							null,
							0,
						)}\nErrors:\n${constraints}`;
			return text;
		}

		let submission_report: string[] = [];
		if (success_count > 0) {
			submission_report = [
				`Successfully submitted ${success_count}/${total_count}:`,
			];
		} else {
			submission_report = [`Submission failed!`];
			if (total_count > 0) {
				submission_report.push(
					`Could not find any report in the submitted file`,
				);
			}
		}

		if (error_reports.length > 0) {
			submission_report.push(`Failed to submit ${error_reports.length}: `);
			submission_report.push(...error_reports.map(error_report_to_text));
		}
		return submission_report.join('\n');
	}

	private parse_default_report(file: string): Promise<any> {
		// create read stream from file
		const objectStream = new StreamObject();
		// const verifierStream = createReadStream(file).pipe(verifier())

		return new Promise((resolve, reject) => {
			try {
				// extract parser stream
				const parserStream = parser();

				const defaultsStream = parserStream
					.pipe(filter({ filter: /^(?!reports).*$/ }))
					.pipe(objectStream);
				const defaultReport = {};

				defaultsStream.on('data', ({ key, value }) => {
					defaultReport[key] = value;
				});

				parserStream.on('error', (error) => {
					reject(error);
				});

				defaultsStream.on('end', () => {
					resolve(defaultReport);
				});
				createReadStream(file).pipe(parserStream);
			} catch (e) {
				reject(e);
			}
		});
	}

	private build_report_stream(file, defaultReport, user: UserDocument): Stream {
		const pipeline = createReadStream(file).pipe(parser());

		const reportsPipeline = pipeline.pipe(pick({ filter: 'reports' }));

		const reportsStream = reportsPipeline.pipe(
			chain([
				new StreamArray(), // convert stream to array
				({ key, value }) => value, // extract the value
				(report) => {
					return { ...defaultReport, ...report };
				}, // merge the defaultReport and the report
				this.convert_object_to_report, // convert instances to SubmitReportDto,
				this.validate_report.bind(this), // validate report and extract errors
				this.user_can_report(user), // validate if user has permission to submit report
			]),
		);
		return reportsStream;
	}

	private async validate_report(
		report: SubmitReportDto,
	): Promise<ValidatedReport> {
		const result = {
			report,
			errors: [] as ValidationError[],
		};
		try {
			const validation_errors: ValidationError[] = await validate(report);
			if (validation_errors.length > 0) {
				this.logger.error(`Errors found in Report validation\n`, report);
				this.logger.error('Validation Errors: ', validation_errors);
			}
			result.errors = validation_errors;
		} catch (e: any) {
			if (e) {
				this.logger.error('Error Validating report: \n', report);
				if (e instanceof Error) {
					this.logger.error(e.message, e.stack, e.name);
				}
			}

			result.errors = [
				{
					target: report,
					property: 'all',
					constraints: {
						ProcessingError: 'The report document is not processable',
					},
				},
			];
		} finally {
			return result;
		}
	}

	private user_can_report(
		user: UserDocument,
	): ({ report, errors }: ValidatedReport) => ValidatedReport {
		return ({ report, errors }: ValidatedReport) => {
			const error = this.check_submission_priviledge(user, report);
			if (error) {
				errors.push(error);
			}
			return {
				report,
				errors,
			};
		};
	}

	private check_submission_priviledge(
		user: UserDocument | null,
		report: SubmitReportDto,
	): ValidationError | null {
		const allowedResources = user?.resources.map(
			({ resource_id }) => resource_id,
		);
		if (allowedResources?.includes(report.resource_id)) {
			return null;
		}
		return {
			target: report,
			property: 'resource_id',
			value: report.resource_id,
			constraints: {
				UserSubmitPermission: `The user does not have permission to submit to the resource ${report.resource_id}`,
			},
			children: [],
		};
	}

	private convert_object_to_report(obj: SubmitReportDto) {
		const instance = plainToInstance(SubmitReportDto, obj);
		console.log(
			'Converting object to report',
			obj.timestamp,
			instance.timestamp,
		);
		return instance;
		// const report = new SubmitReportDto();
		// report.activity_term = obj.activity_term;
		// report.curator_orcid = obj.curator_orcid;
		// report.entity_uri = obj.entity_uri;
		// report.timestamp = new Date(obj.timestamp);
		// report.resource_id = obj.resource_id;

		// return report;
	}
}
