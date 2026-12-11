/** The public credit policy of a resource, as GET partner-resources/:id/credit-policy returns it. */
export interface CreditPolicyResponse {
  policy: CreditPolicy;
  resource_version: number | null;
  rule_credits: Record<string, string[]>;
  term_names: Record<string, string>;
}

export interface PolicyParam {
  value: unknown;
  changeable: boolean;
  text: string;
}

export interface CreditRule {
  id: string;
  text: string;
  params: Record<string, PolicyParam>;
  notes?: string[];
}

export interface CreditPolicy {
  id: string;
  version: number;
  interpreter: string;
  general: Record<string, PolicyParam>;
  rules: CreditRule[];
  not_credited: string[];
  not_captured: string[];
}

export interface LabelRule {
  term: string;
  words: string[];
}
