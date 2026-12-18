import { NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, Input } from "@angular/core";
import {
  EntityAccess,
  isRestrictedAccess,
  isWebAddress,
  readableAddress,
} from "src/app/reports/helpers/entity-address";

/**
 * The entity address of a report, shown the same way on the report page and in every report list:
 * without its protocol, a link only when it is a web address the resource left open, and marked
 * "Restricted access" when the resource restricts it. The font and the truncation come from the
 * place it is shown in. Content given inside the element (an icon) is shown at the end of the link.
 */
@Component({
  selector: "entity-address",
  standalone: true,
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- in a list, the label comes first so that cutting a long address never hides it -->
    @if (isRestricted && layout === "list") {
      <ng-container
        [ngTemplateOutlet]="restrictedAccessLabel"
        [ngTemplateOutletContext]="{ tooltip: justification }"
      ></ng-container>
    }
    @if (isLink) {
      <a
        [href]="url"
        [title]="addressTooltip"
        target="_blank"
        rel="noopener noreferrer"
        class="tw-text-blue-700 hover:tw-underline"
        >{{ shownAddress }}<ng-content></ng-content
      ></a>
    } @else {
      <span [title]="addressTooltip">{{ shownAddress }}</span>
    }
    @if (isRestricted && layout === "page") {
      <span class="tw-block tw-mt-1">
        <ng-container [ngTemplateOutlet]="restrictedAccessLabel"></ng-container>
      </span>
      @if (justification) {
        <span class="tw-block tw-mt-1 tw-font-sans tw-text-sm tw-text-gray-600">{{
          justification
        }}</span>
      }
    }

    <ng-template #restrictedAccessLabel let-tooltip="tooltip">
      <span
        [title]="tooltip ?? ''"
        class="tw-inline-block tw-mr-1.5 tw-rounded tw-bg-slate-100 tw-px-1.5 tw-font-sans tw-text-xs tw-font-medium tw-text-slate-700 tw-ring-1 tw-ring-slate-200 tw-whitespace-nowrap"
        >Restricted access</span
      >
    </ng-template>
  `,
})
export class EntityAddressComponent {
  @Input({ required: true }) url: string;
  /** absent on responses that do not compute it, which are shown as open, as before */
  @Input() access?: EntityAccess;
  @Input() justification?: string;
  /**
   * page: the justification is written below the label;
   * list: the justification is the label's tooltip and the whole address the address's tooltip
   */
  @Input() layout: "page" | "list" = "list";

  get isRestricted(): boolean {
    return isRestrictedAccess(this.access);
  }

  /** a restricted address is never a link, even when a browser could open it */
  get isLink(): boolean {
    return !this.isRestricted && isWebAddress(this.url);
  }

  get shownAddress(): string {
    return readableAddress(this.url);
  }

  /** lists may cut the address, so the whole of it is on hover */
  get addressTooltip(): string | null {
    return this.layout === "list" ? this.url : null;
  }
}
