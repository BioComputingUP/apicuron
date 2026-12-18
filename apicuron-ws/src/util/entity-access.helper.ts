import {
	EntityAccess,
	EntityAccessRule,
} from '../core/schemas/components/entity-access-rule.schema';

/** The access fields a report gets from the entity access rules of its resource. */
export type EntityAccessOfAddress = {
	entity_access: EntityAccess;
	entity_access_justification?: string; // only when the winning rule gives one
};

/** The rule whose prefix is the longest beginning of the address, or undefined when none matches. */
export function findRuleWithLongestMatchingPrefix(
	entityAddress: string,
	rules: EntityAccessRule[],
): EntityAccessRule | undefined {
	const matchingRules = rules.filter((rule) =>
		entityAddress.startsWith(rule.prefix),
	);
	return matchingRules.reduce<EntityAccessRule | undefined>(
		(longest, rule) =>
			!longest || rule.prefix.length > longest.prefix.length ? rule : longest,
		undefined,
	);
}

/**
 * The access status of an entity address under the resource's rules: the matching rule with the
 * longest prefix decides, and an address no rule matches is open.
 */
export function getEntityAccessOfAddress(
	entityAddress: string,
	rules: EntityAccessRule[] = [], // absent when the resource has no rule
): EntityAccessOfAddress {
	const winningRule = findRuleWithLongestMatchingPrefix(entityAddress, rules);
	if (!winningRule) {
		return { entity_access: EntityAccess.OPEN };
	}
	return winningRule.justification
		? {
				entity_access: winningRule.access,
				entity_access_justification: winningRule.justification,
		  }
		: { entity_access: winningRule.access };
}
