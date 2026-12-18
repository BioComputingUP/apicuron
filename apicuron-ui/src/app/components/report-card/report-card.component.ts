import { CommonModule } from "@angular/common";
import { Component, Input } from "@angular/core";
import { RouterLink } from "@angular/router";
import { AngularSvgIconModule } from "angular-svg-icon";
import { ReportLinkComponent } from "src/app/components/report-link/report-link.component";
import { Report } from "src/app/models/report.model";
import { Term } from "src/app/models/term.model";
import { EntityAddressComponent } from "src/app/components/entity-address/entity-address.component";

/**
 * One report in the grid of a contributor's reports: the activity opens the report page,
 * the entry opens the resource's own page for it.
 */
@Component({
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    AngularSvgIconModule,
    ReportLinkComponent,
    EntityAddressComponent,
  ],
  selector: "report-card",
  templateUrl: "./report-card.component.html",
})
export class ReportCardComponent {
  @Input() report: Report;
  /** the activity of the report, with its name, type, score and description */
  @Input() term: Term;
  /** shows two lines of the description; the whole text stays in its tooltip */
  @Input() truncate_description = true;
}
