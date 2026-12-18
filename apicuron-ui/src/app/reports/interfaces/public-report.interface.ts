import { EntityAccess } from "../helpers/entity-address";

/** One change of the report's state. */
export interface PublicReportHistoryEntry {
  type: "created" | "removed" | "restored"; // what happened to the report
  at: string; // when it happened, as an ISO date
}

interface PublicReportResource {
  id: string; // the resource_id, used in the address of the resource page
  name: string; // readable name of the resource
}

/** A public report, as returned by GET /reports/:report_id. Dates are ISO strings. */
export interface ActiveReport {
  state: "active";
  report_id: string; // the permanent identifier of the report
  url: string; // the report page
  contributor: { name: string; orcid: string }; // who is credited
  activity: { name: string; term: string }; // what is credited
  entity: string; // address of what was worked on, as the resource submitted it
  entity_access: EntityAccess; // whether the resource leaves the address open
  entity_access_justification?: string; // the resource's public reason for restricting it
  resource: PublicReportResource; // the resource the contribution was made to
  origin: "submission" | "interpretation"; // sent by the resource, or derived from a GitHub contribution
  activity_time: string; // when the contribution was made
  created: string; // when APICURON first recorded the report
  last_modified: string; // date of the latest history entry
  history: PublicReportHistoryEntry[]; // oldest first
  license: string; // address of the licence
}

/** What is told about a removed report. */
export interface RemovedReport {
  state: "removed";
  report_id: string; // the permanent identifier of the report
  created: string; // when APICURON first recorded the report
  removed_at: string; // when the report was removed
  resource: PublicReportResource; // the resource the contribution was made to
}

/** The answer for an unknown report and for a private one, which are not told apart. */
export interface ReportNotFound {
  state: "not_found";
  report_id: string; // the identifier that was asked for
}

export type PublicReport = ActiveReport | RemovedReport | ReportNotFound;
