import { Component } from "@angular/core";

/** Separates the onboarded partner resources from the onboarding ones listed below it. */
@Component({
  selector: "onboarding-resources-separator",
  template: `
    <div class="tw-flex tw-flex-row tw-items-center tw-gap-3">
      <h3 class="tw-text-lg tw-font-dm-sans tw-font-bold tw-text-gray-800 tw-whitespace-nowrap">
        Onboarding
      </h3>
      <hr class="tw-flex-1 tw-border-t tw-border-gray-300" />
    </div>
    <p class="tw-mt-1 tw-flex tw-items-center tw-gap-1 tw-text-sm tw-text-gray-500">
      Partner resources still connecting to APICURON.
      <a
        routerLink="/docs/onboarding"
        title="What onboarding means"
        aria-label="What onboarding means"
        class="tw-inline-flex tw-text-gray-400 hover:tw-text-apicuron-purple"
      >
        <svg-icon src="assets/svg/info.svg" svgClass="tw-h-4 tw-w-4" aria-hidden="true"></svg-icon>
      </a>
    </p>
  `,
})
export class OnboardingResourcesSeparatorComponent {}
