import { NgModule } from "@angular/core";
import { CommonModule } from "@angular/common";
import { PartnerResourceComponent } from "./partner-resource/partner-resource.component";
import { OnboardingResourcesSeparatorComponent } from "./onboarding-resources-separator/onboarding-resources-separator.component";
import { RouterModule } from "@angular/router";
import { ResourcesService } from "./service/resources.service";
import { HttpClientModule } from "@angular/common/http";
import { AngularSvgIconModule } from "angular-svg-icon";

@NgModule({
  declarations: [PartnerResourceComponent, OnboardingResourcesSeparatorComponent],
  providers: [ResourcesService],
  imports: [CommonModule, HttpClientModule, RouterModule, AngularSvgIconModule],
  exports: [PartnerResourceComponent, OnboardingResourcesSeparatorComponent],
})
export class ResourceModule {}
