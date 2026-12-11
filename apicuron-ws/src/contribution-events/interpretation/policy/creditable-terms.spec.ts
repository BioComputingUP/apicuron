import { creditableTerms } from './creditable-terms';
import { DEFAULT_SOFTWARE_POLICY_V1 } from './default-software.v1';
import { CreditPolicy, findRule } from './policy.types';

describe('creditableTerms', () => {
	it('lists the nine software terms for default-software v1', () => {
		expect(creditableTerms(DEFAULT_SOFTWARE_POLICY_V1)).toEqual([
			'change_shipped',
			'documentation_writing',
			'test_writing',
			'bug_fixing',
			'feature_building',
			'codebase_maintenance',
			'change_reviewing',
			'technical_discussion',
			'change_integration',
		]);
	});

	it('follows the label rules and fallback term of the policy, without duplicates', () => {
		const policy = JSON.parse(JSON.stringify(DEFAULT_SOFTWARE_POLICY_V1)) as CreditPolicy;
		const author = findRule(policy, 'author');
		author.params.label_rules.value = [
			{ term: 'term_creation', words: ['new term'] },
			{ term: 'change_shipped', words: ['release'] },
		];
		expect(creditableTerms(policy).slice(0, 2)).toEqual(['change_shipped', 'term_creation']);
		expect(creditableTerms(policy).filter((term) => term === 'change_shipped')).toHaveLength(1);
	});
});
