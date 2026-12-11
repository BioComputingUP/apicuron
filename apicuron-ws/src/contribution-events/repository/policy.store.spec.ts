/* eslint-disable @typescript-eslint/no-explicit-any */
import { NotFoundException } from '@nestjs/common';
import { DEFAULT_SOFTWARE_POLICY_V1 } from '../interpretation/policy/default-software.v1';
import { POLICY_NOT_APPLICABLE_MESSAGE, PolicyStore } from './policy.store';

describe('PolicyStore.getEffective', () => {
	const storeFindingResource = (resource: unknown) =>
		new PolicyStore({ findOne: jest.fn(() => ({ lean: jest.fn().mockResolvedValue(resource) })) } as any);

	it('gives the default software policy to a resource with a GitHub source', async () => {
		const store = storeFindingResource({ sources: [{ system: 'github', repository_id: '1' }] });

		await expect(store.getEffective('disprot')).resolves.toEqual({
			policy: DEFAULT_SOFTWARE_POLICY_V1,
			reference: { id: 'default-software', base_version: 1, resource_version: null },
		});
	});

	it.each([[{ sources: [] }], [{}]])('says no policy applies to a resource without sources (%j)', async (resource) => {
		await expect(storeFindingResource(resource).getEffective('db')).rejects.toThrow(
			new NotFoundException(POLICY_NOT_APPLICABLE_MESSAGE),
		);
	});

	it('says the resource is not found when it does not exist', async () => {
		await expect(storeFindingResource(null).getEffective('nope')).rejects.toThrow('Resource (nope) Not Found');
	});
});
