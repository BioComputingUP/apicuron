import { EntityAccessRule } from '../core/schemas/components/entity-access-rule.schema';
import { getEntityAccessOfAddress } from './entity-access.helper';

describe('getEntityAccessOfAddress', () => {
	const PRIVATE_ADDRESS = 'https://example-db.org/private/entry/1';
	const PUBLIC_ADDRESS = 'https://example-db.org/public/entry/1';

	it('makes an address open when the resource has no rule', () => {
		expect(getEntityAccessOfAddress(PRIVATE_ADDRESS)).toEqual({
			entity_access: 'open',
		});
		expect(getEntityAccessOfAddress(PRIVATE_ADDRESS, [])).toEqual({
			entity_access: 'open',
		});
	});

	it('makes an address open when no rule matches it', () => {
		const rules: EntityAccessRule[] = [
			{ prefix: 'https://other-db.org/', access: 'restricted' },
		];
		expect(getEntityAccessOfAddress(PRIVATE_ADDRESS, rules)).toEqual({
			entity_access: 'open',
		});
	});

	it('lets the matching rule with the longest prefix win, whatever the rule order', () => {
		const rules: EntityAccessRule[] = [
			{ prefix: 'https://example-db.org/private/', access: 'restricted' },
			{ prefix: 'https://example-db.org/', access: 'open' },
			{ prefix: 'https://example-db.org/private/entry/', access: 'open' },
		];
		expect(getEntityAccessOfAddress(PRIVATE_ADDRESS, rules)).toEqual({
			entity_access: 'open',
		});
		expect(
			getEntityAccessOfAddress('https://example-db.org/private/list', rules),
		).toEqual({ entity_access: 'restricted' });
	});

	it('falls back to the rule with the empty prefix when no longer prefix matches', () => {
		const rules: EntityAccessRule[] = [
			{ prefix: '', access: 'restricted' },
			{ prefix: 'https://example-db.org/public/', access: 'open' },
		];
		expect(getEntityAccessOfAddress(PUBLIC_ADDRESS, rules)).toEqual({
			entity_access: 'open',
		});
		expect(getEntityAccessOfAddress('ECO:0000269', rules)).toEqual({
			entity_access: 'restricted',
		});
	});

	it('gives the justification only when the winning rule has one', () => {
		const rules: EntityAccessRule[] = [
			{
				prefix: 'https://example-db.org/private/',
				access: 'restricted',
				justification: 'Entries under review are visible to reviewers only.',
			},
			{ prefix: '', access: 'restricted' },
		];
		expect(getEntityAccessOfAddress(PRIVATE_ADDRESS, rules)).toEqual({
			entity_access: 'restricted',
			entity_access_justification:
				'Entries under review are visible to reviewers only.',
		});
		expect(getEntityAccessOfAddress(PUBLIC_ADDRESS, rules)).toEqual({
			entity_access: 'restricted',
		});
	});
});
