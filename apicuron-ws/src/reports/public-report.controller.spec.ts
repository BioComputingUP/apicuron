/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment */
import {
	ClassSerializerInterceptor,
	INestApplication,
	Logger,
	VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost, Reflector } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { PartnerResourceRepository } from '../core/repositories/partner-resource.repository';
import { ReportTombstone } from '../core/schemas/report-tombstone.schema';
import { Report } from '../core/schemas/reports.schema';
import { PartnerResource } from '../core/schemas/resource/partner-resource.schema';
import { ExternalEntityAccessRulesService } from '../resources/partner-resources/services/external-entity-access-rules.service';
import { GlobalExceptionFilter } from '../shared/filters/global-exception.filter';
import { requestIdMiddleware } from '../shared/middlewares/request-id.middleware';
import { TransformInterceptor } from '../shared/transformer/transform.interceptor';
import { PublicReportController } from './public-report.controller';
import { PublicReportService } from './services/public-report.service';

describe('PublicReportController GET /reports/:report_id', () => {
	const CREATED = new Date('2024-01-10T00:00:00.000Z');
	const REMOVED = new Date('2024-02-05T00:00:00.000Z');
	const RESTORED = new Date('2024-03-01T00:00:00.000Z');
	const ACTIVITY_TIME = new Date('2016-08-11T09:59:17.000Z');

	// a stored report as the database holds it, with every field a response must not show
	const storedReport = (fields: object = {}) => ({
		_id: 'database-id',
		report_id: 'public-id',
		privacy: 'public',
		league: 'default',
		resource_uri: 'https://registry.identifiers.org/registry/disprot',
		resource_id: 'disprot',
		resource: { resource_id: 'disprot', resource_name: 'DisProt', leagues: [] },
		curator_orcid: '0000-0000-0000-0001',
		user: {
			displayedName: 'A Contributor',
			orcid_id: '0000-0000-0000-0001',
			email: 'contributor@example.org',
			emails: [{ email: 'contributor@example.org' }],
			github_accounts: [{ github_id: '1', login: 'contributor' }],
			privacy: 'public',
			role: 'user',
		},
		activity_term: 'region_first_generation',
		term: { activity_name: 'Region first generation', score: 5, privacy: 'public' },
		league_data: { name: 'default', visibility: 'public' },
		entity_uri: 'https://identifiers.org/disprot:DP00034',
		timestamp: ACTIVITY_TIME,
		metadata: {
			recorded_at: CREATED,
			origin: 'submission',
			backfilled_at: CREATED,
			provenance: {
				source: 'github:repository:1',
				event_id: 'event-1',
				interpreter_version: 'github-pr-roles@1',
				account: { system: 'github', id: 'github-account-1' },
			},
			history: [
				{ type: 'created', at: CREATED },
				{ type: 'removed', at: REMOVED },
				{ type: 'restored', at: RESTORED },
			],
		},
		...fields,
	});
	// what remains of a removed report
	const tombstone = (fields: object = {}) => ({
		_id: 'tombstone-database-id',
		report_id: 'removed-id',
		resource_id: 'disprot',
		league: 'default',
		entity_uri: 'https://identifiers.org/disprot:DP00099',
		activity_term: 'region_first_generation',
		curator_orcid: '0000-0000-0000-0001',
		timestamp: ACTIVITY_TIME,
		recorded_at: CREATED,
		removed_at: REMOVED,
		history: [
			{ type: 'created', at: CREATED },
			{ type: 'removed', at: REMOVED },
		],
		...fields,
	});
	// never in a response, whatever the case (decision 16)
	const FORBIDDEN_KEYS = [
		'_id',
		'privacy',
		'league',
		'resource_uri',
		'provenance',
		'email',
		'emails',
		'github_accounts',
		'account',
		'user',
		'curator_orcid',
	];

	let app: INestApplication;
	let reports: Record<string, object>; // stored reports by report_id
	let tombstones: Record<string, object>; // tombstones by report_id
	let resources: Record<string, object>; // existing resources by resource_id
	let entityAccessRules: object[] | undefined; // the entity_access_rules of the resource disprot
	let reportModel: { findOne: jest.Mock };

	// a model whose findOne answers from one of the records above, applying every field of the filter
	const modelOf = (documents: () => Record<string, object>) => ({
		findOne: jest.fn((filter: Record<string, unknown>) => ({
			lean: async () =>
				Object.values(documents()).find((document) =>
					Object.entries(filter).every(([field, value]) => document[field] === value),
				) ?? null,
		})),
	});
	const get = (report_id: string) =>
		request(app.getHttpServer()).get(`/reports/${report_id}`);
	// every key of a response body, at any depth
	const keysOf = (value: unknown): string[] =>
		value && typeof value === 'object'
			? Object.entries(value).flatMap(([key, nested]) => [key, ...keysOf(nested)])
			: [];

	beforeEach(async () => {
		jest.spyOn(Logger.prototype, 'warn').mockImplementation();
		reports = { 'public-id': storedReport() };
		tombstones = { 'removed-id': tombstone() };
		resources = { disprot: { resource_id: 'disprot', resource_name: 'DisProt' } };
		entityAccessRules = undefined;
		reportModel = modelOf(() => reports);

		const moduleRef = await Test.createTestingModule({
			controllers: [PublicReportController],
			providers: [
				PublicReportService,
				ExternalEntityAccessRulesService,
				{ provide: getModelToken(Report.name), useValue: reportModel },
				{
					// read by ExternalEntityAccessRulesService for the rules of the report's resource
					provide: getModelToken(PartnerResource.name),
					useValue: {
						find: () => ({
							lean: async () => [
								{ resource_id: 'disprot', entity_access_rules: entityAccessRules },
							],
						}),
					},
				},
				{
					provide: getModelToken(ReportTombstone.name),
					useValue: modelOf(() => tombstones),
				},
				{
					provide: PartnerResourceRepository,
					useValue: {
						findOne: async ({ resource_id }) => resources[resource_id] ?? null,
					},
				},
				{
					provide: ConfigService,
					useValue: { getOrThrow: () => 'https://apicuron.org/' },
				},
			],
		}).compile();

		app = moduleRef.createNestApplication();
		// same request handling as main.ts and the global providers of app.module.ts
		app.use(requestIdMiddleware);
		app.useGlobalFilters(new GlobalExceptionFilter(app.get(HttpAdapterHost)));
		app.useGlobalInterceptors(
			new TransformInterceptor(),
			new ClassSerializerInterceptor(app.get(Reflector), {
				enableCircularCheck: true,
				excludeExtraneousValues: true,
			}),
		);
		app.enableVersioning({ type: VersioningType.HEADER, header: 'version' });
		await app.init();
	});

	afterEach(async () => {
		jest.restoreAllMocks();
		await app.close();
	});

	describe('a public report', () => {
		it('answers 200 with the report, without login or version header', async () => {
			const response = await get('public-id').expect(200);

			expect(response.body).toEqual({
				data: {
					report_id: 'public-id',
					url: 'https://apicuron.org/reports/public-id',
					state: 'active',
					contributor: { name: 'A Contributor', orcid: '0000-0000-0000-0001' },
					activity: {
						name: 'Region first generation',
						term: 'region_first_generation',
					},
					entity: 'https://identifiers.org/disprot:DP00034',
					entity_access: 'open',
					resource: { id: 'disprot', name: 'DisProt' },
					origin: 'submission',
					activity_time: ACTIVITY_TIME.toISOString(),
					created: CREATED.toISOString(),
					last_modified: RESTORED.toISOString(),
					history: [
						{ type: 'created', at: CREATED.toISOString() },
						{ type: 'removed', at: REMOVED.toISOString() },
						{ type: 'restored', at: RESTORED.toISOString() },
					],
					license: 'https://apicuron.org/about#license',
				},
			});
		});

		it('gives the entity access and justification of the rule with the longest matching prefix', async () => {
			entityAccessRules = [
				{ prefix: '', access: 'open' },
				{
					prefix: 'https://identifiers.org/disprot:',
					access: 'restricted',
					justification: 'Entries are visible to registered users only.',
				},
			];

			const { body } = await get('public-id').expect(200);

			expect(body.data).toMatchObject({
				entity: 'https://identifiers.org/disprot:DP00034',
				entity_access: 'restricted',
				entity_access_justification: 'Entries are visible to registered users only.',
			});
		});

		it('leaves the justification out when the winning rule has none', async () => {
			entityAccessRules = [{ prefix: '', access: 'restricted' }];

			const { body } = await get('public-id').expect(200);

			expect(body.data.entity_access).toBe('restricted');
			expect(body.data).not.toHaveProperty('entity_access_justification');
		});

		it('answers the same with the version header', async () => {
			const withoutHeader = await get('public-id').expect(200);
			const withHeader = await get('public-id').set('version', '2').expect(200);

			expect(withHeader.body).toEqual(withoutHeader.body);
		});

		it('reads only the fields it shows', async () => {
			await get('public-id').expect(200);

			const [, projection] = reportModel.findOne.mock.calls[0];
			expect(projection.split(' ')).not.toEqual(
				expect.arrayContaining(['user', 'metadata', 'term', 'resource']),
			);
			for (const field of projection.split(' ')) {
				expect(field).not.toMatch(/provenance|email|github|league/);
			}
		});
	});

	describe('a removed report', () => {
		it('answers 410 with its identifier, dates and resource only', async () => {
			const response = await get('removed-id').expect(410);

			const { request_id, ...body } = response.body; // added to every error by the global filter
			expect(request_id).toBe(response.headers['x-request-id']);
			expect(body).toEqual({
				report_id: 'removed-id',
				state: 'removed',
				created: CREATED.toISOString(),
				removed_at: REMOVED.toISOString(),
				resource: { id: 'disprot', name: 'DisProt' },
			});
		});

		it('names the resource by its id when the resource no longer exists', async () => {
			resources = {};

			const response = await get('removed-id').expect(410);

			expect(response.body.resource).toEqual({ id: 'disprot', name: 'disprot' });
		});
	});

	describe('an unknown or private report', () => {
		const notFoundBody = async (report_id: string) => {
			const response = await get(report_id).expect(404);
			const { request_id: _requestId, ...body } = response.body; // differs on every request
			return body;
		};

		it('answers 404 for an unknown report_id', async () => {
			expect(await notFoundBody('unknown-id')).toEqual({
				report_id: 'unknown-id',
				state: 'not_found',
			});
		});

		it('answers a private report exactly like an unknown one', async () => {
			reports['private-id'] = storedReport({ report_id: 'private-id', privacy: 'private' });

			expect(await notFoundBody('private-id')).toEqual({
				report_id: 'private-id',
				state: 'not_found',
			});
		});

		it('does not reveal a private report through a tombstone left with the same id', async () => {
			// a restore stopped between inserting the report and deleting its tombstone
			reports['private-id'] = storedReport({ report_id: 'private-id', privacy: 'private' });
			tombstones['private-id'] = tombstone({ report_id: 'private-id' });

			expect(await notFoundBody('private-id')).toEqual({
				report_id: 'private-id',
				state: 'not_found',
			});
		});
	});

	it('gives no entity access on a removed, unknown or private report', async () => {
		entityAccessRules = [
			{ prefix: '', access: 'restricted', justification: 'Visible to registered users only.' },
		];
		reports['private-id'] = storedReport({ report_id: 'private-id', privacy: 'private' });

		for (const report_id of ['removed-id', 'private-id', 'unknown-id']) {
			const keys = keysOf((await get(report_id)).body);
			expect({ report_id, keys }).not.toEqual({
				report_id,
				keys: expect.arrayContaining(['entity_access']),
			});
			expect({ report_id, keys }).not.toEqual({
				report_id,
				keys: expect.arrayContaining(['entity_access_justification']),
			});
		}
	});

	it('never answers with a field that identifies an account or is internal', async () => {
		reports['private-id'] = storedReport({ report_id: 'private-id', privacy: 'private' });

		for (const report_id of ['public-id', 'removed-id', 'private-id', 'unknown-id']) {
			const { body } = await get(report_id);
			const keys = keysOf(body);
			for (const forbidden of FORBIDDEN_KEYS) {
				expect({ report_id, key: forbidden, present: keys.includes(forbidden) }).toEqual({
					report_id,
					key: forbidden,
					present: false,
				});
			}
		}
	});
});
