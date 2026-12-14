/* eslint-disable @typescript-eslint/no-explicit-any */
import { NotFoundException } from '@nestjs/common';
import { DEFAULT_SOFTWARE_POLICY_V1 } from '../interpretation/policy/default-software.v1';
import { POLICY_NOT_APPLICABLE_MESSAGE } from '../repository/policy.store';
import { CreditPolicyService } from './credit-policy.service';

describe('CreditPolicyService.getPublicPolicy', () => {
	const effective = {
		policy: DEFAULT_SOFTWARE_POLICY_V1,
		reference: { id: 'default-software', base_version: 1, resource_version: null },
	};
	let policyStore: { getEffective: jest.Mock };
	let termFind: jest.Mock;
	let service: CreditPolicyService;

	beforeEach(() => {
		policyStore = { getEffective: jest.fn().mockResolvedValue(effective) };
		termFind = jest.fn(() => ({
			lean: jest.fn().mockResolvedValue([
				{ activity_term: 'bug_fixing', activity_name: 'Bug Fixing' },
				{ activity_term: 'change_shipped', activity_name: 'Change Shipped' },
			]),
		}));
		service = new CreditPolicyService(policyStore as any, { find: termFind } as any);
	});

	it("returns the resource's policy with each term's display name, falling back to the term id", async () => {
		const result = await service.getPublicPolicy('disprot');

		expect(result.policy).toBe(DEFAULT_SOFTWARE_POLICY_V1);
		expect(result.resource_version).toBeNull();
		expect(result.rule_credits.review).toEqual(['change_reviewing']);
		expect(result.rule_credits.author[0]).toBe('change_shipped');
		expect(Object.keys(result.term_names)).toHaveLength(9);
		expect(result.term_names).toMatchObject({
			bug_fixing: 'Bug Fixing',
			change_shipped: 'Change Shipped',
			change_reviewing: 'change_reviewing',
		});
		expect(termFind.mock.calls[0][0]).toMatchObject({ resource_id: 'disprot' });
	});

	it('passes on "no rules apply" for a resource without sources', async () => {
		policyStore.getEffective.mockRejectedValue(new NotFoundException(POLICY_NOT_APPLICABLE_MESSAGE));

		await expect(service.getPublicPolicy('db')).rejects.toThrow(POLICY_NOT_APPLICABLE_MESSAGE);
		expect(termFind).not.toHaveBeenCalled();
	});
});
