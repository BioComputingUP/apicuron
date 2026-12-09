import { NgIf } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import { Component, DestroyRef, OnInit } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";
import { AngularSvgIconModule } from "angular-svg-icon";
import { catchError, distinctUntilChanged, of, switchMap } from "rxjs";
import { AuthService } from "src/app/auth/auth.service";
import { GithubAccount, GithubLinkService, githubLinkErrorMessage } from "../github-link.service";

const DISMISSED_UNTIL_KEY = "github-link-banner-dismissed-until";
const DISMISS_DAYS = 30;

/** What the banner asks for: verifying an account found on the ORCID record, or linking one. */
type Prompt = { kind: "verify"; account: GithubAccount } | { kind: "link" };

/** Bottom banner asking logged-in users who have no linked GitHub account to link one. */
@Component({
  selector: "github-link-banner",
  standalone: true,
  imports: [NgIf, AngularSvgIconModule],
  templateUrl: "./github-link-banner.component.html",
})
export class GithubLinkBannerComponent implements OnInit {
  prompt: Prompt | null = null;
  busy = false;
  error: string | null = null;

  constructor(
    private auth: AuthService,
    private githubLink: GithubLinkService,
    private router: Router,
    private destroyRef: DestroyRef,
  ) {}

  ngOnInit(): void {
    if (this.dismissedRecently() || this.router.url.startsWith("/link-github")) {
      return;
    }
    this.auth.loggedIn$
      .pipe(
        distinctUntilChanged(),
        // on any error (linking not configured, network) the banner stays hidden
        switchMap((loggedIn) => (loggedIn ? this.githubLink.accounts().pipe(catchError(() => of(null))) : of(null))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((accounts) => (this.prompt = accounts ? promptFor(accounts) : null));
  }

  goToGithub(): void {
    this.busy = true;
    this.error = null;
    this.githubLink.start().subscribe({
      next: (authorizeUrl) => window.location.assign(authorizeUrl),
      error: (response: HttpErrorResponse) => {
        this.busy = false;
        this.error = githubLinkErrorMessage(response);
      },
    });
  }

  dismiss(): void {
    const until = Date.now() + DISMISS_DAYS * 24 * 3600 * 1000;
    localStorage.setItem(DISMISSED_UNTIL_KEY, String(until));
    this.prompt = null;
  }

  private dismissedRecently(): boolean {
    return Date.now() < Number(localStorage.getItem(DISMISSED_UNTIL_KEY) ?? 0);
  }
}

/** No prompt once an account is linked; otherwise the suggested account with the most waiting reports, if any. */
function promptFor(accounts: GithubAccount[]): Prompt | null {
  if (accounts.some((account) => account.status === "active")) {
    return null;
  }
  const suggested = accounts
    .filter((account) => account.status === "suggested")
    .sort((a, b) => (b.pending_report_count ?? 0) - (a.pending_report_count ?? 0));
  return suggested.length > 0 ? { kind: "verify", account: suggested[0] } : { kind: "link" };
}
