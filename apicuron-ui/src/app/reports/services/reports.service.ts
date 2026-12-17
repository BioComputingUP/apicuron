import {
  HttpClient,
  HttpErrorResponse,
  HttpParams,
} from "@angular/common/http";
import { Injectable } from "@angular/core";
import { combineLatest, Observable, of, throwError } from "rxjs";
import { catchError, map, shareReplay } from "rxjs/operators";
import { Paginated } from "src/app/interfaces/paginated";
import { Report } from "src/app/models/report.model";
import { GroupedReports } from "src/app/reports/interfaces/grouped-reports.interface";
import {
  ActiveReport,
  PublicReport,
} from "src/app/reports/interfaces/public-report.interface";
import { ReportFilter } from "src/app/reports/interfaces/report-filter.interface";
import { environment } from "src/environments/environment";
import { Term } from "../../models/term.model";

export type ReportsByResourceId = {
  [key: string]: Report[];
};

@Injectable()
export class ReportsService {
  constructor(protected http: HttpClient) { }

  ws = environment.ws + "/";

  getReports(reportFilter: ReportFilter): Observable<Paginated<Report>> {
    const url = `${this.ws}/reports`;

    const httpParams = new HttpParams({ fromObject: reportFilter.serialize() });
    return this.http
      .get(url, {
        headers: {
          version: "2",
        },
        params: httpParams,
      })
      .pipe(
        map((response: Paginated<Report>) => {
          response.data = response.data.map((report) =>
            new Report().deserialize(report)
          );
          return response;
        })
      );
  }

  /** The address of the public JSON of a report. */
  getPublicReportUrl(reportId: string): string {
    return `${environment.ws}/reports/${encodeURIComponent(reportId)}`;
  }

  /**
   * Gets a report by its permanent identifier. The API answers a removed or unknown report with
   * an error status (410, 404) whose body describes it, so these are returned as reports too.
   * Any other error is passed on.
   */
  getPublicReport(reportId: string): Observable<PublicReport> {
    return this.http
      .get<{ data: ActiveReport }>(this.getPublicReportUrl(reportId))
      .pipe(
        map(({ data }): PublicReport => data),
        catchError((response: HttpErrorResponse) => {
          const state = response.error?.state; // only set by this endpoint
          return state === "removed" || state === "not_found"
            ? of(response.error as PublicReport)
            : throwError(() => response);
        })
      );
  }

  getReportsCombineWithTerms(
    reportFilter: ReportFilter,
    terms: Observable<Term[]>
  ): Observable<Paginated<Report>> {
    return combineLatest([this.getReports(reportFilter), terms]).pipe(
      map(([reports, terms]) => {
        reports.data = reports.data.map((report) => {
          report.term = terms.find((term) => term.matchesReport(report));
          if (!report.term) {
            throw new Error(
              `Passed Term in terms Array missing for activity_term ${report.activity_term}`
            );
          }
          return report;
        });
        return reports;
      })
    );
  }

  groupReportsByResourceId(
    reports$: Observable<Paginated<Report>>
  ): Observable<ReportsByResourceId> {
    return reports$.pipe(
      // split the data based on the resource
      map((reportsData: Paginated<Report>) => {
        return reportsData.data.reduce((acc, report) => {
          if (!acc[report.resource_id]) {
            acc[report.resource_id] = [report];
          } else {
            acc[report.resource_id].push(report);
          }

          return acc;
        }, {});
      })
    );
  }

}
