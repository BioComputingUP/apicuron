import { ExternalEntityAccessRulesService } from './external-entity-access-rules.service';

describe('ExternalEntityAccessRulesService.getEntityAccessOfReports', () => {
	// the resources as the database holds them: one with rules, one without the field
	const storedResources = [
		{
			resource_id: 'restricted-db',
			entity_access_rules: [
				{ prefix: '', access: 'restricted', justification: 'Login required.' },
				{ prefix: 'https://restricted-db.org/public/', access: 'open' },
			],
		},
		{ resource_id: 'open-db' },
	];
	let find: jest.Mock;
	let service: ExternalEntityAccessRulesService;

	beforeEach(() => {
		find = jest.fn(() => ({ lean: async () => storedResources }));
		service = new ExternalEntityAccessRulesService({ find } as never);
	});

	it('resolves each report under the rules of its own resource, in the order of the reports', async () => {
		const accessOfReports = await service.getEntityAccessOfReports([
			{ resource_id: 'restricted-db', entity_uri: 'https://restricted-db.org/entry/1' },
			{ resource_id: 'open-db', entity_uri: 'https://restricted-db.org/entry/1' },
			{ resource_id: 'restricted-db', entity_uri: 'https://restricted-db.org/public/1' },
			{ resource_id: 'deleted-db', entity_uri: 'https://restricted-db.org/entry/1' },
		]);

		expect(accessOfReports).toEqual([
			{ entity_access: 'restricted', entity_access_justification: 'Login required.' },
			{ entity_access: 'open' }, // a resource without rules
			{ entity_access: 'open' }, // a longer prefix than the default rule
			{ entity_access: 'open' }, // a resource that no longer exists
		]);
	});

	it('reads the rules of all the reports with one query, naming each resource once', async () => {
		await service.getEntityAccessOfReports([
			{ resource_id: 'restricted-db', entity_uri: 'a' },
			{ resource_id: 'open-db', entity_uri: 'b' },
			{ resource_id: 'restricted-db', entity_uri: 'c' },
		]);

		expect(find).toHaveBeenCalledTimes(1);
		expect(find).toHaveBeenCalledWith(
			{ resource_id: { $in: ['restricted-db', 'open-db'] } },
			{ resource_id: 1, entity_access_rules: 1 },
		);
	});
});
