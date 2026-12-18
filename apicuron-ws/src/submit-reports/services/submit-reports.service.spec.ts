/* eslint-disable @typescript-eslint/no-explicit-any */
import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	InternalServerErrorException,
	NotFoundException,
} from '@nestjs/common';
import { MongoBulkWriteError, MongoServerError } from 'mongodb';
import { SubmitReportsDto } from '../dto/submit-report.dto';
import {
	BulkSubmissionEvent,
	ManyReportsSubmittedEvent,
} from '../events/events';
import { ReportIdentityService } from './report-identity.service';
import { SubmitReportService } from './submit-reports.service';

describe('SubmitReportService', () => {
	const REPORT = {
		resource_id: 'disprot',
		league: 'default',
		entity_uri: 'https://identifiers.org/disprot:DP00034',
		activity_term: 'region_first_generation',
		curator_orcid: '0000-0002-0341-4888',
		timestamp: new Date('2016-08-11T09:59:17.000Z'),
	};
	const REPORT_KEY =
		'a report with resource_id "disprot", league "default", entity_uri "https://identifiers.org/disprot:DP00034", activity_term "region_first_generation", curator_orcid "0000-0002-0341-4888" and timestamp "2016-08-11T09:59:17.000Z"';
	const submission = (fields: Partial<SubmitReportsDto> = {}) =>
		({
			reports: [REPORT, REPORT, REPORT],
			...fields,
		} as unknown as SubmitReportsDto);

	let service: SubmitReportService;
	let reportModelMock: {
		insertMany: jest.Mock;
		find: jest.Mock;
		create: jest.Mock;
		findOne: jest.Mock;
	};
	let reportRemovalMock: { removeReports: jest.Mock };
	// a submitted report of disprot stored before, and missing from the test submissions
	const STORED_REPORT = {
		_id: 'stored-id',
		...REPORT,
		entity_uri: 'https://identifiers.org/disprot:DP00099',
	};
	let eventEmitterMock: { emitAsync: jest.Mock };
	let resourcesMock: { get_resource: jest.Mock };
	let validatorMock: { validateReports: jest.Mock; validateReport: jest.Mock };

	const duplicateError = (insertedCount: number, index: number) =>
		new MongoBulkWriteError(
			{
				message: 'E11000 duplicate key error collection: reports',
				code: 11000,
				writeErrors: [{ index, code: 11000 }],
			} as any,
			{ insertedCount } as any,
		);

	let tombstoneModelMock: { find: jest.Mock; deleteMany: jest.Mock };
	const storedTombstones = (tombstones: object[]) =>
		tombstoneModelMock.find.mockReturnValue({
			lean: jest.fn().mockResolvedValue(tombstones),
		});
	const tombstoneOf = (report: object, report_id: string) => ({
		...report,
		report_id,
		recorded_at: new Date('2024-01-10'),
		removed_at: new Date('2024-02-05'),
		history: [
			{ type: 'created', at: new Date('2024-01-10') },
			{ type: 'removed', at: new Date('2024-02-05') },
		],
	});
	const storedReportId = (report_id: string) =>
		reportModelMock.findOne.mockReturnValue({
			lean: jest.fn().mockResolvedValue({ report_id }),
		});
	const createdMetadata = (fields: object = {}) => ({
		recorded_at: expect.any(Date),
		origin: 'submission',
		history: [{ type: 'created', at: expect.any(Date) }],
		...fields,
	});

	beforeEach(() => {
		// by default no key was removed before, so every report is created
		tombstoneModelMock = { find: jest.fn(), deleteMany: jest.fn() };
		storedTombstones([]);
		reportModelMock = {
			// every report given is inserted
			insertMany: jest.fn(async (docs: unknown[]) => ({
				insertedCount: docs.length,
				acknowledged: true,
			})),
			find: jest.fn().mockReturnValue({
				lean: jest.fn().mockResolvedValue([STORED_REPORT]),
			}),
			create: jest.fn(),
			findOne: jest
				.fn()
				.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) }),
		};
		reportRemovalMock = { removeReports: jest.fn().mockResolvedValue(1) };
		eventEmitterMock = { emitAsync: jest.fn().mockResolvedValue([]) };
		resourcesMock = {
			get_resource: jest.fn().mockResolvedValue({ resource_id: 'disprot' }),
		};
		validatorMock = {
			validateReports: jest
				.fn()
				.mockImplementation(async (reports: unknown[]) =>
					reports.map((report) => ({ report })),
				),
			validateReport: jest.fn().mockResolvedValue({ report: REPORT }),
		};
		service = new SubmitReportService(
			reportModelMock as any,
			eventEmitterMock as any,
			resourcesMock as any,
			validatorMock as any,
			new ReportIdentityService(tombstoneModelMock as any),
			reportRemovalMock as any,
		);
	});

	describe('insertReports', () => {
		it('returns the already stored, inserted and removed counts', async () => {
			const result = await service.insertReports(
				submission({ delete_all: ['disprot'] }),
			);

			expect(result.insertedCount).toBe(3);
			expect(result.alreadyStoredCount).toBe(0);
			expect(result.deletedReports).toEqual({
				disprot: { alreadyStored: 0, inserted: 3, removed: 1, deletedCount: 1, acknowledged: true },
			});
		});

		it('turns a duplicate report into a conflict naming its index and key', async () => {
			reportModelMock.insertMany.mockRejectedValue(duplicateError(2, 2));

			const error = await service
				.insertReports(submission({ delete_all: ['disprot'] }))
				.then(
					() => null,
					(err: ConflictException) => err,
				);

			expect(error).toBeInstanceOf(ConflictException);
			expect(error?.getResponse()).toEqual({
				statusCode: 409,
				error: 'Conflict',
				message: `Duplicate report at index 2: ${REPORT_KEY} already exists. 2 report(s) preceding it were inserted, and delete_all removed nothing`,
				insertedCount: 2,
			});
		});

		it('deletes the tombstones of the restored reports inserted before a duplicate only', async () => {
			const first = { ...REPORT, entity_uri: 'https://identifiers.org/disprot:DP00001' };
			const second = { ...REPORT, entity_uri: 'https://identifiers.org/disprot:DP00002' };
			storedTombstones([tombstoneOf(first, 'id-first'), tombstoneOf(second, 'id-second')]);
			reportModelMock.insertMany.mockRejectedValue(duplicateError(1, 1));

			await service
				.insertReports(submission({ reports: [first, second] as any }))
				.catch(() => null);

			expect(tombstoneModelMock.deleteMany).toHaveBeenCalledTimes(1);
			expect(tombstoneModelMock.deleteMany).toHaveBeenCalledWith({
				report_id: { $in: ['id-first'] },
			});
		});

		it('names the report_id of the existing report in a duplicate conflict', async () => {
			storedReportId('existing-id');
			reportModelMock.insertMany.mockRejectedValue(duplicateError(0, 0));

			const error = (await service
				.insertReports(submission())
				.catch((err) => err)) as ConflictException;

			expect(error.getResponse()).toMatchObject({
				existing_report_id: 'existing-id',
				message: expect.stringContaining('already exists as report_id "existing-id"'),
			});
		});

		it('does not mention delete_all when nothing was deleted', async () => {
			reportModelMock.insertMany.mockRejectedValue(duplicateError(0, 0));

			const error = await service
				.insertReports(submission())
				.catch((err: ConflictException) => err);

			expect((error as ConflictException).message).toBe(
				`Duplicate report at index 0: ${REPORT_KEY} already exists. 0 report(s) preceding it were inserted`,
			);
		});

		it.each([
			new BadRequestException('reports.0: League unknown does not exist'),
			new ForbiddenException('forbidden'),
		])('propagates the http exception %p', async (exception) => {
			validatorMock.validateReports.mockRejectedValue(exception);

			await expect(service.insertReports(submission())).rejects.toBe(exception);
		});

		it('hides unexpected errors behind an internal server error', async () => {
			reportModelMock.insertMany.mockRejectedValue(
				new Error('connection lost'),
			);

			await expect(service.insertReports(submission())).rejects.toBeInstanceOf(
				InternalServerErrorException,
			);
		});

		it('does not delete anything when validation fails', async () => {
			validatorMock.validateReports.mockRejectedValue(
				new BadRequestException('Resource(s) not found: unknown'),
			);

			await expect(
				service.insertReports(submission({ delete_all: ['disprot'] })),
			).rejects.toBeInstanceOf(BadRequestException);
			expect(reportRemovalMock.removeReports).not.toHaveBeenCalled();
		});
	});

	describe('delete_all', () => {
		// a submitted report of disprot with its own entity, stored or not depending on the test
		const reportOf = (entity: string, fields: object = {}) => ({
			...REPORT,
			entity_uri: `https://identifiers.org/disprot:${entity}`,
			...fields,
		});
		// what startDeleteAllDiff reads for the stored reports: the key and the document _id
		const storedSubmittedReports = (reports: object[]) =>
			reportModelMock.find.mockReturnValue({
				lean: jest.fn().mockResolvedValue(reports),
			});
		const inserted = () => reportModelMock.insertMany.mock.calls[0][0];
		// the event names emitted, in order
		const emittedEvents = () =>
			eventEmitterMock.emitAsync.mock.calls.map(([name]) => name);

		it('reads only the submitted reports of the listed resources', async () => {
			await service.startDeleteAllDiff(['disprot']);

			expect(reportModelMock.find).toHaveBeenCalledWith(
				{ resource_id: { $in: ['disprot'] }, 'metadata.origin': 'submission' },
				'resource_id league entity_uri activity_term curator_orcid timestamp',
			);
		});

		it('refuses an unknown resource before writing anything', async () => {
			resourcesMock.get_resource.mockResolvedValue(null);

			await expect(
				service.insertReports(submission({ delete_all: ['unknown'] })),
			).rejects.toBeInstanceOf(BadRequestException);
			expect(reportModelMock.insertMany).not.toHaveBeenCalled();
			expect(reportRemovalMock.removeReports).not.toHaveBeenCalled();
		});

		it('inserts the new reports, leaves the resubmitted ones and removes the others', async () => {
			storedSubmittedReports([
				{ _id: 'resubmitted-id', ...reportOf('DP00001') },
				{ _id: 'not-resubmitted-id', ...reportOf('DP00002') },
			]);
			const newReport = reportOf('DP00003');

			const result = await service.insertReports(
				submission({
					reports: [reportOf('DP00001'), newReport] as any,
					delete_all: ['disprot'],
				}),
			);

			expect(inserted()).toEqual([expect.objectContaining({ entity_uri: newReport.entity_uri })]);
			expect(reportRemovalMock.removeReports).toHaveBeenCalledWith({
				_id: { $in: ['not-resubmitted-id'] },
			});
			expect(result.insertedCount).toBe(1);
			expect(result.alreadyStoredCount).toBe(1);
			expect(result.deletedReports.disprot).toMatchObject({
				alreadyStored: 1,
				inserted: 1,
				removed: 1,
			});
		});

		it('writes nothing and recomputes nothing when the same reports are resubmitted', async () => {
			storedSubmittedReports([{ _id: 'stored-id', ...reportOf('DP00001') }]);

			const result = await service.insertReports(
				submission({ reports: [reportOf('DP00001')] as any, delete_all: ['disprot'] }),
			);

			expect(inserted()).toEqual([]);
			expect(reportRemovalMock.removeReports).not.toHaveBeenCalled();
			expect(result.alreadyStoredCount).toBe(1);
			expect(eventEmitterMock.emitAsync).not.toHaveBeenCalled();
		});

		it('recomputes a changed delete_all resource whole and applies the reports of other resources one by one', async () => {
			storedSubmittedReports([]);
			const ofPdb = reportOf('DP00002', { resource_id: 'pdb' });

			await service.insertReports(
				submission({
					reports: [reportOf('DP00001'), ofPdb] as any,
					delete_all: ['disprot'],
				}),
			);

			expect(emittedEvents()).toEqual([ManyReportsSubmittedEvent, BulkSubmissionEvent.name]);
			const [[, manyReports], [, bulk]] = eventEmitterMock.emitAsync.mock.calls;
			expect(manyReports.reports.map((report) => report.resource_id)).toEqual(['pdb']);
			expect(bulk.resource_ids).toEqual(['disprot']);
		});

		it('removes nothing when a duplicate stops the insert', async () => {
			reportModelMock.insertMany.mockRejectedValue(duplicateError(0, 0));

			await service
				.insertReports(submission({ delete_all: ['disprot'] }))
				.catch(() => null);

			expect(reportRemovalMock.removeReports).not.toHaveBeenCalled();
		});

		it('names a duplicate by its index in the submission, counting the resubmitted reports', async () => {
			storedSubmittedReports([{ _id: 'stored-id', ...reportOf('DP00001') }]);
			// inserted: DP00002 then DP00003, which is the duplicate, at index 2 of the submission
			reportModelMock.insertMany.mockRejectedValue(duplicateError(1, 1));

			const error = (await service
				.insertReports(
					submission({
						reports: [reportOf('DP00001'), reportOf('DP00002'), reportOf('DP00003')] as any,
						delete_all: ['disprot'],
					}),
				)
				.catch((err) => err)) as ConflictException;

			expect(error.message).toMatch(/^Duplicate report at index 2: .*DP00003/);
		});

		it('does not insert a single report already stored for a delete_all resource', async () => {
			storedSubmittedReports([{ _id: 'stored-id', ...REPORT }]);
			const deleteAllDiff = await service.startDeleteAllDiff(['disprot']);

			const result = await service.insertReport(REPORT as any, {
				preventEvents: true,
				deleteAllDiff,
			});

			expect(result.alreadyStored).toBe(true);
			expect(reportModelMock.create).not.toHaveBeenCalled();
			expect(await deleteAllDiff.removeReportsNotResubmitted()).toEqual({
				disprot: { alreadyStored: 1, inserted: 0, removed: 0 },
			});
		});

		it('counts a single inserted report for its delete_all resource', async () => {
			storedSubmittedReports([]);
			const deleteAllDiff = await service.startDeleteAllDiff(['disprot']);

			const result = await service.insertReport(REPORT as any, {
				preventEvents: true,
				deleteAllDiff,
			});

			expect(result.alreadyStored).toBe(false);
			expect(reportModelMock.create).toHaveBeenCalledTimes(1);
			expect(await deleteAllDiff.removeReportsNotResubmitted()).toEqual({
				disprot: { alreadyStored: 0, inserted: 1, removed: 0 },
			});
		});
	});

	describe('metadata', () => {
		const PROVENANCE = {
			source: 'github:repository:1171533853',
			event_id: 'event_1',
			interpreter_version: 'github-pr-roles@1',
			account: { system: 'github' as const, id: '70889826' },
		};
		// what the validator builds from a body that carried its own metadata: the body is spread into the report
		const reportWithClientMetadata = () => ({
			...REPORT,
			metadata: {
				recorded_at: new Date('2000-01-01'),
				origin: 'interpretation',
				provenance: PROVENANCE,
			},
		});
		const created = () => reportModelMock.create.mock.calls[0][0];
		const inserted = () => reportModelMock.insertMany.mock.calls[0][0];

		beforeEach(() => {
			validatorMock.validateReport.mockImplementation(async () => ({
				report: { ...REPORT },
			}));
			validatorMock.validateReports.mockImplementation(
				async (reports: unknown[]) =>
					reports.map((report: object) => ({ report: { ...report } })),
			);
		});

		it('records a single report as a submission by default, at insertion time', async () => {
			const before = new Date();
			await service.insertReport(REPORT as any);

			const { metadata } = created();
			expect(metadata).toEqual(createdMetadata());
			expect(metadata.recorded_at.getTime()).toBeGreaterThanOrEqual(before.getTime());
		});

		it('records the origin and provenance it is given', async () => {
			await service.insertReport(
				REPORT as any,
				undefined,
				'interpretation',
				PROVENANCE,
			);

			expect(created().metadata).toEqual(
				createdMetadata({ origin: 'interpretation', provenance: PROVENANCE }),
			);
		});

		it('records every report of a batch as a submission with one recording time', async () => {
			await service.insertReports(submission());

			const docs = inserted();
			expect(docs).toHaveLength(3);
			for (const doc of docs) {
				expect(doc.metadata).toEqual(createdMetadata());
				expect(doc.metadata.recorded_at).toBe(docs[0].metadata.recorded_at);
			}
		});

		it('does not store metadata sent by a client', async () => {
			validatorMock.validateReport.mockResolvedValue({ report: reportWithClientMetadata() });
			validatorMock.validateReports.mockImplementation(async (reports: unknown[]) =>
				reports.map(() => ({ report: reportWithClientMetadata() })),
			);

			await service.insertReport(REPORT as any);
			await service.insertReports(submission());

			for (const doc of [created(), ...inserted()]) {
				expect(doc.metadata).toEqual(createdMetadata());
				expect(doc.metadata.recorded_at.getFullYear()).not.toBe(2000);
			}
		});
	});

	describe('insertReport', () => {
		it('names the report_id of the existing report in a duplicate conflict', async () => {
			storedReportId('existing-id');
			reportModelMock.create.mockRejectedValue(
				Object.assign(
					new MongoServerError({ message: 'E11000', code: 11000 }),
					{ keyValue: REPORT },
				),
			);

			const error = (await service
				.insertReport(REPORT as any)
				.catch((err) => err)) as ConflictException;

			expect(error.message).toBe(
				`Duplicate report: ${REPORT_KEY} already exists as report_id "existing-id"`,
			);
			expect(error.getResponse()).toMatchObject({ existing_report_id: 'existing-id' });
		});

		it('turns a duplicate report into a conflict naming its key', async () => {
			reportModelMock.create.mockRejectedValue(
				Object.assign(
					new MongoServerError({ message: 'E11000', code: 11000 }),
					{ keyValue: REPORT },
				),
			);

			await expect(
				service.insertReport(REPORT as any, { preventEvents: true }),
			).rejects.toThrow(
				new ConflictException(`Duplicate report: ${REPORT_KEY} already exists`),
			);
		});

		it('keeps the status of a client error raised while validating the report', async () => {
			const unknownResource = new NotFoundException('Resource with ID unknown not found.');
			validatorMock.validateReport.mockRejectedValue(unknownResource);

			await expect(
				service.insertReport(REPORT as any, { preventEvents: true }),
			).rejects.toBe(unknownResource);
		});
	});
});
