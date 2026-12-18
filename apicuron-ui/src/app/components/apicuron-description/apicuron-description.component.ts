import { ChangeDetectionStrategy, Component } from "@angular/core";

/**
 * What APICURON is, in one paragraph, shared by the landing page and the About page so both say
 * the same. The page wraps it in its own paragraph, which sets the font size.
 */
@Component({
  selector: "apicuron-description",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    Publications and their metrics capture only part of research. Much of the
    work that sustains it goes unrecognised: curated data, research software,
    training materials and more. The
    <a
      href="https://nto-registry.org/"
      target="_blank"
      rel="noopener noreferrer"
      class="tw-font-medium tw-text-apicuron-red tw-underline hover:tw-no-underline"
      >NTO Registry</a
    >
    calls these non-traditional research outputs (NTOs). APICURON collects
    contribution events from partner resources, currently covering data
    curation, research software and training. It turns them into
    <strong class="tw-font-semibold tw-text-gray-900">statistics</strong>,
    <strong class="tw-font-semibold tw-text-gray-900">achievements</strong>
    and
    <strong class="tw-font-semibold tw-text-gray-900">leaderboards</strong>,
    and gives every contributor a
    <strong class="tw-font-semibold tw-text-gray-900">public profile</strong>
    they can share.
  `,
})
export class ApicuronDescriptionComponent {}
