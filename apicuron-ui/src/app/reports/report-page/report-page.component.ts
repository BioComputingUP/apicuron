import { AsyncPipe, DatePipe, NgTemplateOutlet } from "@angular/common";
import { Component } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { Observable, of } from "rxjs";
import { catchError, map, switchMap } from "rxjs/operators";
import { EntityAddressComponent } from "src/app/components/entity-address/entity-address.component";
import { isRestrictedAccess } from "../helpers/entity-address";
import { buildLinkProblemIssueUrl } from "../helpers/link-problem-issue";
import { PublicReport } from "../interfaces/public-report.interface";
import { ReportsModule } from "../reports.module";
import { ReportsService } from "../services/reports.service";

/** The report could not be loaded (server or network error), so nothing is known about it. */
interface ReportLoadFailure {
  state: "failed";
}

/** Public page of one report, opened by its permanent identifier. */
@Component({
  selector: "app-report-page",
  standalone: true,
  imports: [
    AsyncPipe,
    DatePipe,
    NgTemplateOutlet,
    RouterLink,
    ReportsModule,
    EntityAddressComponent,
  ],
  templateUrl: "./report-page.component.html",
})
export class ReportPageComponent {
  /** what the page shows; its state picks the part of the template */
  report$: Observable<PublicReport | ReportLoadFailure>;

  readonly dateFormat = "d MMMM y, HH:mm 'UTC'";

  readonly originLabels = {
    submission: "Reported by the resource",
    interpretation: "Derived from a GitHub contribution",
  };

  readonly historyLabels = {
    created: "Created",
    removed: "Removed",
    restored: "Restored",
  };

  readonly isRestrictedAccess = isRestrictedAccess;
  readonly buildLinkProblemIssueUrl = buildLinkProblemIssueUrl;

  constructor(route: ActivatedRoute, private reports: ReportsService) {
    this.report$ = route.paramMap.pipe(
      map((params) => params.get("reportId")),
      switchMap((reportId) =>
        reports
          .getPublicReport(reportId)
          .pipe(catchError(() => of<ReportLoadFailure>({ state: "failed" })))
      )
    );
  }

  jsonUrl(reportId: string): string {
    return this.reports.getPublicReportUrl(reportId);
  }
}
