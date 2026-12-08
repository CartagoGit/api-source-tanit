import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from "@angular/core";

import {
  CLIENT_HTTP_MECHANISMS,
  CLIENT_HTTP_TECHNOLOGY,
} from "../../../../../contracts/constants/core/project-technology-registry.constant";
import type { ProjectTechnologyInventory } from "../../../../../contracts/constants/core/project-technology.constant";
import type { IClientUsage } from "../../../../../contracts/interfaces/core/client-consumption.interface";
import { TechnologyInventoryClient } from "../../core/api/technology-inventory.client";
import { ExternalLinkService } from "../../core/host/external-link.service";
import { I18nService } from "../../core/i18n/i18n.service";
import { TechnologyInventoryComponent } from "./technology-inventory.component";

@Component({
  selector: "tanit-call-technology",
  standalone: true,
  imports: [TechnologyInventoryComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "./call-technology.component.html",
  styleUrls: ["./technology-details.scss"],
})
export class CallTechnologyComponent {
  readonly i18n = inject(I18nService);
  readonly links = inject(ExternalLinkService);
  private readonly client = inject(TechnologyInventoryClient);
  readonly usage = input.required<IClientUsage>();
  readonly scope = input.required<object>();
  readonly projectRoot = input.required<string | null>();
  readonly open = signal(false);
  readonly mechanism = computed(() => CLIENT_HTTP_MECHANISMS[this.usage().evidence.recognizer]);
  readonly usesPackage = computed(() => CLIENT_HTTP_TECHNOLOGY[this.usage().evidence.recognizer] !== null);
  readonly inventory = signal<ProjectTechnologyInventory | null>(null);
  readonly error = signal<string | null>(null);

  constructor() {
    effect((onCleanup) => {
      if (!this.open()) return;
      const root = this.projectRoot();
      const scope = this.scope();
      const usage = this.usage();
      const technology = CLIENT_HTTP_TECHNOLOGY[usage.evidence.recognizer];
      if (root === null || technology === null) return;

      this.inventory.set(null);
      this.error.set(null);
      let current = true;
      onCleanup(() => { current = false; });
      void this.client.inspect(scope, root).then((groups) => {
        if (!current) return;
        const workspace = groups.reduce<ProjectTechnologyInventory[number] | undefined>((closest, group) => {
          const path = group.relativePath;
          const belongs = path === "" || usage.location.file.startsWith(`${path}/`);
          return belongs && path.length > (closest?.relativePath.length ?? -1) ? group : closest;
        }, undefined);
        const technologies = workspace?.technologies.filter(({ id }) => id === technology);
        this.inventory.set(workspace && technologies?.length ? [{ ...workspace, technologies, observedHttp: [] }] : []);
      }).catch((error: unknown) => {
        if (current) this.error.set(error instanceof Error ? error.message : String(error));
      });
    });
  }
}
