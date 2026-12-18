import { CommonModule } from "@angular/common";
import { Component, Input } from "@angular/core";
import { RouterLink } from "@angular/router";
import { ReportLinkComponent } from "src/app/components/report-link/report-link.component";
import { Report } from "src/app/models/report.model";
import {
  isWebAddress,
  readableAddress,
} from "src/app/reports/helpers/entity-address";

/** A contributor's reports as rows; each report must carry its term. */
@Component({
  selector: "report-table",
  standalone: true,
  imports: [CommonModule, RouterLink, ReportLinkComponent],
  templateUrl: "./report-table.component.html",
  styleUrls: [],
})
export class ReportTableComponent {
  @Input()
  reports: Report[];

  readonly isWebAddress = isWebAddress;
  readonly readableAddress = readableAddress;
}
