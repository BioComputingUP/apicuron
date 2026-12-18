import { isPlatformBrowser } from "@angular/common";
import {
  AfterViewInit,
  Component,
  ElementRef,
  Inject,
  OnDestroy,
  PLATFORM_ID,
} from "@angular/core";
import { ArticleReference, TeamMember } from "src/constants";
import { environment } from "src/environments/environment";

/** A section of the page in the table of contents; a group lists its sections as children. */
interface TableOfContentsEntry {
  id: string; // the section's anchor, as in about#governance
  label: string;
  children?: TableOfContentsEntry[];
}

// a section is the one being read while its top is in this band below the navigation bar
const READING_BAND = "-112px 0px -70% 0px";

@Component({
  selector: "app-about",
  templateUrl: "./about.component.html",
  styleUrls: ["./about.component.scss"],
})
export class AboutComponent implements AfterViewInit, OnDestroy {
  constants = environment.constants;

  protected readonly tableOfContents: TableOfContentsEntry[] = [
    { id: "about", label: "About" },
    { id: "funding", label: "Funding" },
    { id: "governance", label: "Governance" },
    { id: "team", label: "APICURON team" },
    { id: "how-to-cite", label: "How to cite" },
    { id: "related-articles", label: "Related articles" },
    { id: "becomemember", label: "Become a member" },
    { id: "contact", label: "Contact" },
    {
      id: "policies",
      label: "Policies",
      children: [
        { id: "terms", label: "Terms of Service" },
        { id: "privacy", label: "Privacy" },
        { id: "elsi-policy", label: "ELSI policy" },
        { id: "license", label: "License" },
        { id: "qa-life-cycle-plan", label: "QA Life Cycle Plan" },
      ],
    },
  ];

  protected readonly teamMembers: {
    current: TeamMember[];
    previous: TeamMember[];
  } = this.constants.members;

  protected readonly relatedArticles: ArticleReference[] =
    this.constants.articles;

  /** the section being read, highlighted in the table of contents */
  protected readingSectionId?: string;
  private readingSectionObserver?: IntersectionObserver;

  constructor(
    private readonly host: ElementRef<HTMLElement>,
    @Inject(PLATFORM_ID) private readonly platformId: object
  ) {}

  ngAfterViewInit(): void {
    // a page rendered on the server is not scrolled
    if (isPlatformBrowser(this.platformId)) {
      this.followReadingSection();
    }
  }

  ngOnDestroy(): void {
    this.readingSectionObserver?.disconnect();
  }

  /**
   * Sets readingSectionId to the section whose top last entered the reading band. Only sections
   * without sections inside are followed, so inside Policies the policy being read is highlighted.
   */
  private followReadingSection(): void {
    this.readingSectionObserver = new IntersectionObserver(
      (entries) => {
        const enteringSection = entries.find((entry) => entry.isIntersecting);
        if (enteringSection) {
          this.readingSectionId = enteringSection.target.id;
        }
      },
      { rootMargin: READING_BAND }
    );
    this.host.nativeElement
      .querySelectorAll<HTMLElement>("section[id]")
      .forEach((section) => {
        if (!section.querySelector("section")) {
          this.readingSectionObserver?.observe(section);
        }
      });
  }
}
