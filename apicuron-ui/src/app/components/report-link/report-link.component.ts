import { SlicePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, Input } from "@angular/core";
import { RouterLink } from "@angular/router";

/** The start of a report ID, linking to the report page. The full ID shows on hover. */
@Component({
  selector: "report-link",
  standalone: true,
  imports: [RouterLink, SlicePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (reportId) {
      <a
        [routerLink]="['/reports', reportId]"
        [title]="'Report ' + reportId"
        [attr.aria-label]="'Report ' + reportId"
        class="tw-font-mono tw-text-xs tw-text-apicuron-purple-500 hover:tw-underline"
        >{{ reportId | slice: 0 : 8 }}</a
      >
    }
  `,
})
export class ReportLinkComponent {
  /** the report_id; missing on reports the API has not given one yet, which show no link */
  @Input() reportId?: string;
}
