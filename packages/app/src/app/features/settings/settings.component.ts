import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { POSTMAN_SECURE_STORAGE_SERVICE, SecureStorageService } from "../../core/host/secure-storage.service";
import { I18nService } from "../../core/i18n/i18n.service";
import { ThemeStore } from "../../core/state/theme.store";

@Component({
  selector: "tanit-settings",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "./settings.component.html",
  styleUrls: ["./settings.component.scss"],
})
export class SettingsComponent {
  readonly i18n = inject(I18nService);
  readonly key = signal("");
  readonly sessionOnly = signal(false);
  readonly message = signal<string | null>(null);
  readonly failure = signal<string | null>(null);
  readonly running = signal(false);
  readonly storage = inject(SecureStorageService);
  readonly themes = inject(ThemeStore);
  /**
   * Where the key goes.
   *
   * It is the name the push screen reads it back from, so it is not
   * written here: it is the storage's own name, and the storage
   * module declares it.
   */
  private readonly service = POSTMAN_SECURE_STORAGE_SERVICE;

  async save(): Promise<void> {
    if (this.key().trim() === "") {
      this.failure.set(this.i18n.translate("settings.needKey"));
      return;
    }
    this.running.set(true);
    this.message.set(null);
    this.failure.set(null);
    try {
      if (this.sessionOnly()) this.storage.saveSession(this.service, this.key());
      else await this.storage.save(this.service, this.key());
      this.key.set("");
      this.message.set(
        this.sessionOnly()
          ? this.i18n.translate("settings.keySession")
          : this.i18n.translate("settings.keySaved"),
      );
    } catch (error) {
      this.failure.set(error instanceof Error ? error.message : String(error));
    } finally {
      this.running.set(false);
    }
  }

  async forget(): Promise<void> {
    this.running.set(true);
    this.message.set(null);
    this.failure.set(null);
    try {
      await this.storage.delete(this.service);
      this.key.set("");
      this.message.set(this.i18n.translate("settings.keyRemoved"));
    } catch (error) {
      this.failure.set(error instanceof Error ? error.message : String(error));
    } finally {
      this.running.set(false);
    }
  }

  inputValue(event: Event): string { return (event.target as HTMLInputElement).value; }
  checked(event: Event): boolean { return (event.target as HTMLInputElement).checked; }

  /** Where the key went, in the language the person is reading. */
  describeWhere(): string {
    return this.storage.keyLocation() === "keychain"
      ? this.i18n.translate("settings.keychain")
      : this.i18n.translate("settings.windowOnly");
  }

  changeLocale(event: Event): void {
    this.i18n.setLocale((event.target as HTMLSelectElement).value);
  }
}
