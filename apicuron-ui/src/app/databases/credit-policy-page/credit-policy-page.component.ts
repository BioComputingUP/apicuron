import { Component } from "@angular/core";
import { HttpErrorResponse } from "@angular/common/http";
import { ActivatedRoute } from "@angular/router";
import { combineLatest, Observable, of } from "rxjs";
import { catchError, map, switchMap } from "rxjs/operators";
import {
  CreditPolicy,
  CreditPolicyResponse,
  CreditRule,
  LabelRule,
  PolicyParam,
} from "../../interfaces/credit-policy";
import { DatabasesService } from "../services/databases.service";

interface RuleCard {
  text: string;
  earns: string[];
  params: PolicyParam[];
  notes: string[];
}

interface PolicyPage {
  resourceId: string;
  resourceName: string;
  policy?: CreditPolicy;
  cards?: RuleCard[];
  termNames?: Record<string, string>;
  basics?: string[];
  hasAdjustable?: boolean;
  error?: string;
}

// display names of the places labels are read from; an unknown source shows its id
const LABEL_SOURCE_NAMES: Record<string, string> = {
  pr_labels: "Labels of the pull request",
  closing_issue_labels: "Labels of the issues it closes",
};

/** Public page showing how a resource's GitHub contributions are credited, rendered from its credit policy. */
@Component({
  selector: "app-credit-policy-page",
  templateUrl: "./credit-policy-page.component.html",
})
export class CreditPolicyPageComponent {
  page$: Observable<PolicyPage>;

  constructor(route: ActivatedRoute, databases: DatabasesService) {
    this.page$ = route.paramMap.pipe(
      map((params) => params.get("resource_id")),
      switchMap((resourceId) =>
        combineLatest([
          databases.get_resource(resourceId).pipe(
            map(({ data }) => data.resource_name),
            catchError(() => of(resourceId))
          ),
          databases.get_credit_policy(resourceId).pipe(
            map((response) => ({ response, error: undefined })),
            catchError((error: HttpErrorResponse) =>
              of({ response: undefined, error: error.error?.message ?? "The rules could not be loaded." })
            )
          ),
        ]).pipe(
          map(([resourceName, { response, error }]) =>
            response ? toPolicyPage(resourceId, resourceName, response) : { resourceId, resourceName, error }
          )
        )
      )
    );
  }

  termName(page: PolicyPage, term: string): string {
    return page.termNames?.[term] ?? term;
  }

  labelSourceName(source: string): string {
    return LABEL_SOURCE_NAMES[source] ?? source;
  }

  // parameter values are rendered by their shape, so the page needs no change when a parameter is added
  isLabelRules(value: unknown): value is LabelRule[] {
    return (
      Array.isArray(value) &&
      value.length > 0 &&
      value.every((item) => typeof item?.term === "string" && Array.isArray(item?.words))
    );
  }

  isList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
  }

  isBoolean(value: unknown): value is boolean {
    return typeof value === "boolean";
  }

  isText(value: unknown): value is string {
    return typeof value === "string";
  }
}

function toPolicyPage(resourceId: string, resourceName: string, response: CreditPolicyResponse): PolicyPage {
  const cards = response.policy.rules.map((rule) => toRuleCard(rule, response));
  return {
    resourceId,
    resourceName,
    policy: response.policy,
    termNames: response.term_names,
    cards,
    basics: Object.values(response.policy.general).map((param) => param.text),
    hasAdjustable: cards.some((card) => card.params.some((param) => param.changeable)),
  };
}

function toRuleCard(rule: CreditRule, response: CreditPolicyResponse): RuleCard {
  return {
    text: rule.text,
    earns: (response.rule_credits[rule.id] ?? []).map((term) => response.term_names[term] ?? term),
    params: Object.values(rule.params),
    notes: rule.notes ?? [],
  };
}
