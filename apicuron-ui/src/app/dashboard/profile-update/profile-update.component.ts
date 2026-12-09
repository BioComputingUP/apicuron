import { Component, OnInit } from "@angular/core";
import { FormArray, FormBuilder, FormControl, FormGroup, Validators } from "@angular/forms";
import { ToastrService } from "ngx-toastr";
import { take } from "rxjs";
import { AuthService } from "src/app/auth/auth.service";
import { UpdateUser, User } from "src/app/models/User.model";
import { EmailVisibilityType } from "src/app/util/privacy.helper";
import { UsersService } from "../services/users.service";

type EmailForm = FormGroup<{
  email: FormControl<string>;
  primary: FormControl<boolean>;
  visibility: FormControl<EmailVisibilityType>; // stored as is: nothing reads it yet
}>;

/** The profile settings page: GitHub accounts, profile visibility, and the user's emails. */
@Component({
  selector: "profile-component",
  templateUrl: "./profile-update.component.html",
})
export class ProfileUpdateComponent implements OnInit {
  private user: User;

  form = this.formBuilder.nonNullable.group({
    privacy: ["public", Validators.pattern(/^(private|public)$/)],
    acceptsEmails: [false],
    emails: this.formBuilder.array<EmailForm>([]),
  });
  newEmail = new FormControl("", { nonNullable: true, validators: [Validators.email, Validators.required] });

  constructor(
    private formBuilder: FormBuilder,
    private auth: AuthService,
    private userService: UsersService,
    private toastr: ToastrService,
  ) {}

  ngOnInit(): void {
    this.auth.user$.pipe(take(1)).subscribe((user) => {
      this.user = user;
      user.emails.forEach((email) => this.emails.push(this.emailForm(email.email, email.primary, email.visibility)));
      this.form.patchValue({ privacy: user.privacy ?? "public", acceptsEmails: user.acceptsEmails });
    });
  }

  get emails(): FormArray<EmailForm> {
    return this.form.controls.emails;
  }

  selectPrivacy(value: "public" | "private"): void {
    this.form.controls.privacy.setValue(value);
    this.form.markAsDirty();
  }

  makeContactEmail(index: number): void {
    this.emails.controls.forEach((email, i) => email.controls.primary.setValue(i === index));
    this.form.markAsDirty();
  }

  addEmail(): void {
    const address = this.newEmail.value.trim();
    this.newEmail.markAsTouched();
    if (this.newEmail.invalid) {
      return;
    }
    if (this.emails.value.some((email) => email.email === address)) {
      this.newEmail.setErrors({ duplicate: true });
      return;
    }
    this.emails.push(this.emailForm(address, this.emails.length === 0, EmailVisibilityType.private));
    this.newEmail.reset();
    this.form.markAsDirty();
  }

  removeEmail(index: number): void {
    const wasContact = this.emails.at(index).value.primary;
    this.emails.removeAt(index);
    if (wasContact && this.emails.length > 0) {
      this.makeContactEmail(0);
    }
    this.form.markAsDirty();
  }

  save(): void {
    if (this.form.invalid) {
      return;
    }
    const { privacy, acceptsEmails, emails } = this.form.getRawValue();
    const update = new UpdateUser().deserialize({ orcid_id: this.user.orcid_id, privacy, acceptsEmails, emails });
    this.userService.updateUser(update).subscribe({
      next: () => {
        this.form.markAsPristine();
        this.toastr.success("Your profile settings are saved.", "Saved");
      },
      error: () => this.toastr.error("Your profile settings could not be saved. Try again.", "Not saved"),
    });
  }

  private emailForm(email: string, primary: boolean, visibility: EmailVisibilityType): EmailForm {
    return this.formBuilder.nonNullable.group({
      email: [email],
      primary: [primary],
      visibility: [visibility],
    });
  }
}
