import { HttpClient, HttpErrorResponse } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { map, Observable } from "rxjs";
import { environment } from "src/environments/environment";

export type GithubAccount = {
  github_id: string;
  login: string;
  source: "github_oauth" | "orcid_researcher_url";
  status: "active" | "suggested";
  linked_at?: string;
  first_observed_at: string;
  pending_report_count?: number;
};

/** Calls the backend routes that link the logged-in user's GitHub accounts. */
@Injectable({ providedIn: "root" })
export class GithubLinkService {
  private readonly path = `${environment.ws}/github-link`;
  private readonly headers = { version: "2" };

  constructor(private http: HttpClient) {}

  /** The GitHub page where the user approves the link. */
  start(): Observable<string> {
    return this.http
      .post<{ data: { authorize_url: string } }>(`${this.path}/start`, {}, { headers: this.headers })
      .pipe(map((response) => response.data.authorize_url));
  }

  /** Starts linking and sends the browser to GitHub; a failure comes back as the observable's error. */
  goToGithub(): Observable<void> {
    return this.start().pipe(map((authorizeUrl) => window.location.assign(authorizeUrl)));
  }

  complete(code: string, state: string): Observable<{ github_id: string; login: string }> {
    return this.http
      .post<{ data: { github_id: string; login: string } }>(
        `${this.path}/complete`,
        { code, state },
        { headers: this.headers },
      )
      .pipe(map((response) => response.data));
  }

  accounts(): Observable<GithubAccount[]> {
    return this.http
      .get<{ data: GithubAccount[] }>(`${this.path}/accounts`, { headers: this.headers })
      .pipe(map((response) => response.data));
  }

  unlink(githubId: string): Observable<void> {
    return this.http.delete<void>(`${this.path}/accounts/${encodeURIComponent(githubId)}`, {
      headers: this.headers,
    });
  }
}

/** The backend's message for a failed call; validation errors come as a list. */
export function githubLinkErrorMessage(response: HttpErrorResponse): string {
  const message = response.error?.message;
  if (Array.isArray(message)) return message.join("\n");
  return message ?? "Something went wrong. Please try again later.";
}
