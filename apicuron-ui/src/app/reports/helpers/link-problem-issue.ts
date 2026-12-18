import { environment } from "src/environments/environment";
import { ActiveReport } from "../interfaces/public-report.interface";

/**
 * The address that opens a new GitHub issue about the entity link of a report, with its title and
 * body filled in, so the report and the address it is about never have to be copied by hand.
 * The issue is public, so the body holds nothing about the contributor.
 */
export function buildLinkProblemIssueUrl(
  report: Pick<ActiveReport, "report_id" | "url" | "entity">
): string {
  const title = `Problem with link in report ${report.report_id}`;
  const body = [
    `Report page: ${report.url}`,
    `Entity address: ${report.entity}`,
    "",
    "Describe the problem:",
    "",
    "",
  ].join("\n");
  const newIssueAddress = `${environment.constants.issueTracker}/new`;
  return `${newIssueAddress}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}
