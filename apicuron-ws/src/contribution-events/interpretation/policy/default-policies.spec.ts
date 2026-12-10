import { INTERPRETER_VERSION } from '../github-pr.interpreter';
import { findDefaultPolicy } from './default-policies';
import { DEFAULT_SOFTWARE_POLICY_V1 } from './default-software.v1';
import { findRule } from './policy.types';

describe('default policies', () => {
	it('finds a published version by id and version', () => {
		expect(findDefaultPolicy('default-software', 1)).toBe(DEFAULT_SOFTWARE_POLICY_V1);
		expect(findDefaultPolicy('default-software', 2)).toBeUndefined();
		expect(findDefaultPolicy('unknown', 1)).toBeUndefined();
	});

	it('default-software v1 names the interpreter that reads it', () => {
		expect(DEFAULT_SOFTWARE_POLICY_V1.interpreter).toBe(INTERPRETER_VERSION);
	});
});

describe('findRule', () => {
	it('returns the rule with that id', () => {
		expect(findRule(DEFAULT_SOFTWARE_POLICY_V1, 'review').credits).toEqual(['change_reviewing']);
	});

	it('throws when the policy has no such rule', () => {
		const policy = { ...DEFAULT_SOFTWARE_POLICY_V1, rules: [] };
		expect(() => findRule(policy, 'author')).toThrow('no "author" rule');
	});
});
