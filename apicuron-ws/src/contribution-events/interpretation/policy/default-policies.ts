import { DEFAULT_SOFTWARE_POLICY_V1 } from './default-software.v1';
import { CreditPolicy } from './policy.types';

/** Every published default policy version, so credits recorded under an old version can still be explained. */
const DEFAULT_POLICIES: CreditPolicy[] = [DEFAULT_SOFTWARE_POLICY_V1];

export function findDefaultPolicy(id: string, version: number): CreditPolicy | undefined {
	return DEFAULT_POLICIES.find((policy) => policy.id === id && policy.version === version);
}
