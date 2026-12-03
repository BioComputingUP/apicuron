import { DatePipe, NgFor, NgIf } from "@angular/common";
import { HttpErrorResponse } from "@angular/common/http";
import { Component, OnInit } from "@angular/core";
import { GithubAccount, GithubLinkService, githubLinkErrorMessage } from "../github-link.service";

/**
 * The "GitHub accounts" section of the profile page: shows the user's linked and suggested
 * GitHub accounts, and sends them to GitHub to link or verify one.
 */
@Component({
  selector: "github-accounts",
  standalone: true,
  imports: [NgFor, NgIf, DatePipe],
  templateUrl: "./github-accounts.component.html",
})
export class GithubAccountsComponent implements OnInit {
  accounts: GithubAccount[] = [];
  loading = true;
  error: string | null = null;
  unlinkCandidate: GithubAccount | null = null; // the account whose unlink is waiting for confirmation
  busy = false;

  constructor(private githubLink: GithubLinkService) {}

  ngOnInit(): void {
    this.loadAccounts();
  }

  get activeAccounts(): GithubAccount[] {
    return this.accounts.filter((account) => account.status === "active");
  }

  get suggestedAccounts(): GithubAccount[] {
    return this.accounts.filter((account) => account.status === "suggested");
  }

  linkedDate(account: GithubAccount): string {
    return account.linked_at ?? account.first_observed_at;
  }

  /** Linking a new account and verifying a suggested one both start at GitHub, where the user picks the account. */
  goToGithub(): void {
    this.busy = true;
    this.error = null;
    this.githubLink.start().subscribe({
      next: (authorizeUrl) => window.location.assign(authorizeUrl),
      error: (response: HttpErrorResponse) => this.fail(response),
    });
  }

  confirmUnlink(): void {
    const account = this.unlinkCandidate;
    this.busy = true;
    this.error = null;
    this.githubLink.unlink(account.github_id).subscribe({
      next: () => {
        this.unlinkCandidate = null;
        this.busy = false;
        this.loadAccounts();
      },
      error: (response: HttpErrorResponse) => this.fail(response),
    });
  }

  private loadAccounts(): void {
    this.loading = true;
    this.githubLink.accounts().subscribe({
      next: (accounts) => {
        this.accounts = accounts;
        this.loading = false;
      },
      error: (response: HttpErrorResponse) => {
        this.loading = false;
        this.fail(response);
      },
    });
  }

  private fail(response: HttpErrorResponse): void {
    this.busy = false;
    this.error = githubLinkErrorMessage(response);
  }
}
