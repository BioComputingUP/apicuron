import { Location, NgIf } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import { Component, OnInit } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { take } from "rxjs";
import { AuthService } from "src/app/auth/auth.service";
import { GithubLinkService, githubLinkErrorMessage } from "../github-link.service";

type Outcome = "linking" | "linked" | "failed" | "cancelled" | "logged-out";

/**
 * The page GitHub sends the browser back to after the user approved (or refused) the link.
 * It passes the code and state from the URL to the backend, which finishes the link, and shows the result.
 */
@Component({
  selector: "github-link-callback",
  standalone: true,
  imports: [NgIf, RouterLink],
  templateUrl: "./github-link-callback.component.html",
})
export class GithubLinkCallbackComponent implements OnInit {
  outcome: Outcome = "linking";
  linkedLogin = "";
  errorMessage = "";

  constructor(
    private route: ActivatedRoute,
    private location: Location,
    private auth: AuthService,
    private githubLink: GithubLinkService,
  ) {}

  ngOnInit(): void {
    const { code, state, error } = this.route.snapshot.queryParams;
    // keeps the code and state out of the browser history and out of anything that copies the address
    this.location.replaceState("/link-github/callback");

    if (error === "access_denied") {
      this.outcome = "cancelled";
      return;
    }
    if (!code || !state) {
      this.fail("This page only works when GitHub opens it. Start linking again from your profile.");
      return;
    }

    this.auth.loggedIn$.pipe(take(1)).subscribe((loggedIn) => {
      if (loggedIn) {
        this.completeLink(code, state);
      } else {
        this.outcome = "logged-out";
      }
    });
  }

  logIn(): void {
    this.auth.openOauthDialog();
  }

  private completeLink(code: string, state: string): void {
    this.githubLink.complete(code, state).subscribe({
      next: ({ login }) => {
        this.linkedLogin = login;
        this.outcome = "linked";
      },
      error: (response: HttpErrorResponse) => this.fail(githubLinkErrorMessage(response)),
    });
  }

  private fail(message: string): void {
    this.errorMessage = message;
    this.outcome = "failed";
  }
}
