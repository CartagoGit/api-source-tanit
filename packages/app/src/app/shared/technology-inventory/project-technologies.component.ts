import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from "@angular/core";

import type { ProjectTechnologyInventory } from "../../../../../contracts/constants/core/project-technology.constant";
import type { IServiceDetail } from "../../../../../contracts/interfaces/core/services.interface";
import { TechnologyInventoryClient } from "../../core/api/technology-inventory.client";
import { I18nService } from "../../core/i18n/i18n.service";
import { ProjectStore } from "../../core/state/project.store";
import { TechnologyInventoryComponent } from "./technology-inventory.component";

type ProjectTechnologiesState =
  | { kind: "loading" }
  | { kind: "ready"; inventory: ProjectTechnologyInventory; framework?: string }
  | { kind: "error"; text: string };

@Component({
  selector: "tanit-project-technologies",
  standalone: true,
  imports: [TechnologyInventoryComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "./project-technologies.component.html",
  styleUrls: ["./technology-details.scss"],
})
export class ProjectTechnologiesComponent {
  readonly i18n = inject(I18nService);
  private readonly project = inject(ProjectStore);
  private readonly client = inject(TechnologyInventoryClient);
  readonly service = input<IServiceDetail>();
  readonly serviceId = input<string>();
  readonly open = signal(false);
  readonly state = signal<ProjectTechnologiesState | null>(null);

  constructor() {
    effect((onCleanup) => {
      const snapshot = this.project.summary();
      if (!this.open() || !snapshot) return;
      const service = this.service();
      const requestedService = this.serviceId();
      let current = true;
      onCleanup(() => { current = false; });
      this.state.set({ kind: "loading" });

      void Promise.all([
        this.client.inspect(snapshot, snapshot.projectRoot),
        requestedService ? this.client.service(snapshot, requestedService) : Promise.resolve(service),
      ]).then(([inventory, detail]) => {
        if (!current) return;
        const groups = detail === undefined ? inventory : inventory.filter(({ relativePath }) =>
          relativePath === (detail.workspacePath ?? ""));
        this.state.set({ kind: "ready", inventory: groups, framework: detail?.framework });
      }).catch((error: unknown) => {
        if (current) this.state.set({ kind: "error", text: error instanceof Error ? error.message : String(error) });
      });
    });
  }
}
