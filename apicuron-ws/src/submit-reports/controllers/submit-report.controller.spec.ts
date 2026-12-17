/* eslint-disable @typescript-eslint/no-explicit-any */
import {
	ConflictException,
	ExecutionContext,
	INestApplication,
	Logger,
	ValidationPipe,
	VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { useContainer } from 'class-validator';
import { model } from 'mongoose';
import * as request from 'supertest';
import { SubmitBulkTask } from 'src/scheduler/tasks/submit_bulk.task';
import { HasAResourceGuard } from '../../auth/guards/belongs-to-resource.guard';
import { LocalAuthGuard } from '../../auth/guards/local-auth.guard';
import { Report, ReportSchema } from '../../core/schemas/reports.schema';
import { PartnerResourcesService } from '../../resources/partner-resources/services/partner-resources.service';
import { GlobalExceptionFilter } from '../../shared/filters/global-exception.filter';
import { requestIdMiddleware } from '../../shared/middlewares/request-id.middleware';
import { SubmitReportsDto } from '../dto/submit-report.dto';
import { SubmitReportService } from '../services/submit-reports.service';
import { EntityUriValid } from '../validators/entity-uri';
import { SubmitReportsController } from './submit-report.controller';

describe('SubmitReportsController POST /reports', () => {
	const ORCID = '0000-0002-0341-4888';
	const FORBIDDEN_MESSAGE = `Your account (${ORCID}) does not manage "another_resource". It manages [disprot].`;
	const RESOURCE = {
		resource_id: 'disprot',
		resource_uri: 'https://registry.identifiers.org/registry/disprot',
		resource_url: 'https://disprot.org/',
		allowedUrlsPrefix: ['https://identifiers.org'],
	};
	const REPORT = {
		activity_term: 'region_first_generation',
		timestamp: '2016-08-11T09:59:17.000Z',
		curator_orcid: ORCID,
		entity_uri: 'https://identifiers.org/disprot:DP00034',
	};

	let app: INestApplication;
	let currentUser: { orcid_id: string; resources: { resource_id: string }[] };
	let reportServiceMock: { insertReports: jest.Mock; insertReport: jest.Mock };
	let bulkTaskMock: { run: jest.Mock };
	let resourcesMock: { get_resource: jest.Mock; exists: jest.Mock };
	let callback: jest.Mock;
	let warnSpy: jest.SpyInstance;

	const failedLog = (status: number, reason: string) =>
		expect.stringMatching(
			new RegExp(
				`^\\[[\\w-]+\\] POST /reports by ${ORCID} failed with ${status} in \\d+ms: ${reason}`,
			),
		);

	const post = (body: unknown) =>
		request(app.getHttpServer())
			.post('/reports')
			.set('version', '2')
			.send(body as object);

	beforeEach(async () => {
		currentUser = { orcid_id: ORCID, resources: [{ resource_id: 'disprot' }] };
		callback = jest.fn().mockResolvedValue(undefined);
		reportServiceMock = {
			insertReport: jest.fn(),
			insertReports: jest
				.fn()
				.mockImplementation(async (submission: SubmitReportsDto) => ({
					insertedCount: submission.reports.length,
					alreadyStoredCount: 0,
					deletedReports: {},
					callback,
				})),
		};
		bulkTaskMock = { run: jest.fn().mockResolvedValue(undefined) };
		resourcesMock = {
			get_resource: jest.fn().mockResolvedValue(RESOURCE),
			exists: jest.fn().mockResolvedValue(true),
		};
		warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
		jest.spyOn(Logger.prototype, 'verbose').mockImplementation();

		const moduleFixture = await Test.createTestingModule({
			controllers: [SubmitReportsController],
			providers: [
				EntityUriValid,
				{ provide: SubmitReportService, useValue: reportServiceMock },
				{ provide: PartnerResourcesService, useValue: resourcesMock },
				{ provide: SubmitBulkTask, useValue: bulkTaskMock },
				{ provide: ConfigService, useValue: { get: () => 'local' } },
			],
		})
			.overrideGuard(LocalAuthGuard)
			.useValue({
				canActivate: (context: ExecutionContext) => {
					context.switchToHttp().getRequest().user = currentUser;
					return true;
				},
			})
			.overrideGuard(HasAResourceGuard)
			.useValue({ canActivate: () => currentUser.resources.length > 0 })
			.compile();

		app = moduleFixture.createNestApplication();
		// same setup as main.ts and app.module.ts
		useContainer(app, { fallbackOnErrors: true });
		app.use(requestIdMiddleware);
		app.useGlobalFilters(new GlobalExceptionFilter(app.get(HttpAdapterHost)));
		app.useGlobalPipes(
			new ValidationPipe({
				transformOptions: {
					enableImplicitConversion: true,
				},
				stopAtFirstError: true,
				transform: true,
				forbidUnknownValues: false,
				skipMissingProperties: false,
				whitelist: true,
			}),
		);
		app.enableVersioning({ type: VersioningType.HEADER, header: 'version' });
		await app.init();
	});

	afterEach(async () => {
		jest.restoreAllMocks();
		await app.close();
	});

	it('submits reports using the global resource_id', async () => {
		const response = await post({
			resource_id: 'disprot',
			reports: [REPORT, REPORT],
		}).expect(201);

		expect(response.body).toEqual({
			message: 'Successfully submitted 2 of 2 report(s)',
			submittedCount: 2,
			insertedCount: 2,
			alreadyStoredCount: 0,
			resource_ids: ['disprot'],
			deletedReports: {},
		});
		const [submission] = reportServiceMock.insertReports.mock
			.calls[0] as SubmitReportsDto[];
		expect(submission.reports.map((r) => r.resource_id)).toEqual([
			'disprot',
			'disprot',
		]);
		expect(callback).toHaveBeenCalled();
	});

	it('rejects reports without any resource_id with a 400', async () => {
		const response = await post({ reports: [REPORT] }).expect(400);

		expect(response.body.message).toEqual([
			'reports.0.resource_id should not be empty',
		]);
		expect(reportServiceMock.insertReports).not.toHaveBeenCalled();
		expect(warnSpy).toHaveBeenCalledWith(
			failedLog(400, 'reports.0.resource_id should not be empty'),
		);
	});

	it('forbids submitting to a resource the user does not manage', async () => {
		resourcesMock.get_resource.mockResolvedValue({
			...RESOURCE,
			resource_id: 'another_resource',
		});

		const response = await post({
			resource_id: 'disprot',
			reports: [REPORT, { ...REPORT, resource_id: 'another_resource' }],
		}).expect(403);

		expect(response.body.message).toBe(FORBIDDEN_MESSAGE);
		expect(reportServiceMock.insertReports).not.toHaveBeenCalled();
		expect(warnSpy).toHaveBeenCalledWith(failedLog(403, ''));
	});

	it('forbids deleting the reports of a resource the user does not manage', async () => {
		const response = await post({
			resource_id: 'disprot',
			reports: [REPORT],
			delete_all: ['another_resource'],
		}).expect(403);

		expect(response.body.message).toBe(FORBIDDEN_MESSAGE);
		expect(reportServiceMock.insertReports).not.toHaveBeenCalled();
	});

	describe('POST /reports/bulk', () => {
		const postBulk = (path = '/reports/bulk') =>
			request(app.getHttpServer())
				.post(path)
				.set('version', '2')
				.attach('reports', Buffer.from('{"reports":[]}'), 'reports.json');

		it('forbids deleting the reports of a resource the user does not manage', async () => {
			const response = await postBulk()
				.field('delete_all[]', 'another_resource')
				.expect(403);

			expect(response.body.message).toBe(FORBIDDEN_MESSAGE);
			expect(bulkTaskMock.run).not.toHaveBeenCalled();
		});

		it('applies the same check to the delete-all query parameter', async () => {
			await postBulk('/reports/bulk?delete-all=another_resource').expect(403);

			expect(bulkTaskMock.run).not.toHaveBeenCalled();
		});

		it('forbids the request when only some of the resources are managed', async () => {
			const response = await postBulk()
				.field('delete_all[]', 'disprot')
				.field('delete_all[]', 'another_resource')
				.expect(403);

			expect(response.body.message).toBe(FORBIDDEN_MESSAGE);
			expect(bulkTaskMock.run).not.toHaveBeenCalled();
		});

		it('lets a manager delete the reports of their resource', async () => {
			await postBulk().field('delete_all[]', 'disprot').expect(201);

			expect(bulkTaskMock.run).toHaveBeenCalledWith(
				[],
				expect.objectContaining({
					orcid_id: ORCID,
					delete_existing: ['disprot'],
				}),
			);
		});

		it('forbids users that do not manage any resource', async () => {
			currentUser = { orcid_id: ORCID, resources: [] };

			await postBulk().expect(403);

			expect(bulkTaskMock.run).not.toHaveBeenCalled();
		});

		it('leaves the per-report permission check to the task when not deleting', async () => {
			await postBulk().expect(201);

			expect(bulkTaskMock.run).toHaveBeenCalledWith(
				[],
				expect.objectContaining({ delete_existing: [] }),
			);
		});
	});

	it('answers a single submission with the documented fields, without the contributor account', async () => {
		const submitted = { ...REPORT, resource_id: 'disprot' };
		// what insertReport returns: the stored document, with its copy of the contributor's account
		const ReportModel = model(Report.name, ReportSchema);
		const storedReport = new ReportModel({
			...submitted,
			report_id: 'report-id',
			league: 'default',
			privacy: 'public',
			user: { orcid_id: ORCID, email: 'contributor@example.org' },
			metadata: { recorded_at: new Date(), origin: 'submission' },
		});
		reportServiceMock.insertReport.mockResolvedValue({
			report: storedReport,
			callback,
		});

		const response = await request(app.getHttpServer())
			.post('/reports/single')
			.set('version', '2')
			.send(submitted)
			.expect(201);

		expect(response.body).toEqual({
			...submitted,
			report_id: 'report-id',
			league: 'default',
			privacy: 'public',
		});
	});

	it('responds with the conflict raised on duplicate reports', async () => {
		reportServiceMock.insertReports.mockRejectedValue(
			new ConflictException({
				statusCode: 409,
				error: 'Conflict',
				message: 'Duplicate report at index 0',
				insertedCount: 0,
				deletedReports: {},
			}),
		);

		const response = await post({
			resource_id: 'disprot',
			reports: [REPORT],
		}).expect(409);

		expect(response.body).toMatchObject({
			message: 'Duplicate report at index 0',
			insertedCount: 0,
			request_id: response.headers['x-request-id'],
		});
		expect(warnSpy).toHaveBeenCalledWith(
			failedLog(409, 'Duplicate report at index 0'),
		);
	});
});
