import { Injectable } from "@angular/core";
import { combineLatest, Observable } from "rxjs";
import { HttpClient, HttpHeaders, HttpParams } from "@angular/common/http";

import { environment } from "../../../environments/environment";
import { AuthService } from "../../auth/auth.service";
import { catchError, map, pluck, shareReplay, switchMap } from "rxjs/operators";
import { Term } from "../../models/term.model";
import { BadgeDef } from "../../models/badge-def.model";
import { Medal } from "../../models/medal.model";
import { Resource } from "../../models/resource.model";
import { CreditPolicyResponse } from "../../interfaces/credit-policy";

type ResourceList = {
  data: Array<Resource>;
  warning?: Array<string> | string;
  count?: number;
};

@Injectable({
  providedIn: "root",
})
export class DatabasesService {
  resources_list$: Observable<ResourceList>;
  constructor(private http: HttpClient) {
    this.resources_list$ = this.http
      .get<ResourceList>(this.partnerResourcesPath, {
        responseType: "json",
        headers: {
          version: "2",
        },
      })
      .pipe(shareReplay());
  }
  private partnerResourcesPath = environment.ws + "/partner-resources";
  private resourcesPath = environment.ws + "/resources";
  private termsPath = environment.ws + "/terms";

  get_resources() {
    return this.resources_list$;
  }

  create_resource(resource_data: Object) {
    const data = this.http.put(this.resourcesPath, resource_data, {
      responseType: "json",
      headers: {
        version: "2",
      },
    });
    return data;
  }

  update_resource(resource_data: Object) {
    const data = this.http.put(this.partnerResourcesPath, resource_data, {
      responseType: "json",
      headers: {
        version: "2",
      },
    });

    return data;
  }

  

  /** How many reports of the resource wait for their contributor to link a GitHub account. */
  get_pending_report_count(resource_id: string): Observable<number> {
    return this.http
      .get<{ data: { count: number } }>(
        `${environment.ws}/pending-reports/resources/${encodeURIComponent(resource_id)}/count`,
        { headers: { version: "2" } }
      )
      .pipe(map(({ data }) => data.count));
  }

  /** The rules that turn the resource's GitHub contributions into credit; 404 when it has no GitHub repository. */
  get_credit_policy(resource_id: string): Observable<CreditPolicyResponse> {
    return this.http
      .get<{ data: CreditPolicyResponse }>(
        `${this.partnerResourcesPath}/${encodeURIComponent(resource_id)}/credit-policy`,
        { headers: { version: "2" } }
      )
      .pipe(map(({ data }) => data));
  }

  get_resource(resource_id: string): Observable<{ data: Resource}> {
    const response = this.http.get<{ data: Resource }>(
      `${this.partnerResourcesPath}/${resource_id}`,
      {
        responseType: "json",
        headers: {
          version: "2",
        },
      }
    );

    const instance$ = response.pipe(
      map(({ data}) => ({ data: new Resource().deserialize(data)}))
    )
    return instance$;
  }

  get_resource_leaderboard(resource_id: string) {
    const response = this.http.get(
      `${environment.ws}/statistics/leaderboard/${resource_id}`,
      {
        responseType: "json",
        headers: {
          version: "2",
        },
        params: {
          limit: "10",
        },
      }
    );
    return response;
  }

  get_resource_weekly_leaderboard(resource_id: string) {
    const response = this.http.get(
      `${environment.ws}/weekly-statistics/${resource_id}/leaderboard`,
      {
        responseType: "json",
        headers: {
          version: "2",
        },
        params: {
          limit: "10",
        },
      }
    );
    return response;
  }
}
