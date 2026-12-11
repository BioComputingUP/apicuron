import { CreditPolicy } from './policy.types';

/** Every activity term the policy can credit, each once, in rule order. */
export function creditableTerms(policy: CreditPolicy): string[] {
	const terms = policy.rules.flatMap((rule) =>
		rule.id === 'author'
			? [rule.params.fallback_term.value, ...rule.params.label_rules.value.map((labelRule) => labelRule.term)]
			: rule.credits,
	);
	return [...new Set(terms)];
}
