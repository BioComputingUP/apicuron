import { CreditPolicy, CreditRule } from './policy.types';

/** The terms a rule can credit; each person earns at most one of them per pull request. */
export function ruleCredits(rule: CreditRule): string[] {
	if (rule.id !== 'author') return rule.credits;
	const { fallback_term, label_rules } = rule.params;
	return [...new Set([fallback_term.value, ...label_rules.value.map((labelRule) => labelRule.term)])];
}

/** Every activity term the policy can credit, each once, in rule order. */
export function creditableTerms(policy: CreditPolicy): string[] {
	return [...new Set(policy.rules.flatMap(ruleCredits))];
}
