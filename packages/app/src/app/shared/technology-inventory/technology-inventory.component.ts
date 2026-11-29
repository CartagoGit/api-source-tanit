import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";

import type { ProjectTechnologyInventory } from "../../../../../contracts/constants/core/project-technology.constant";
import { ExternalLinkService } from "../../core/host/external-link.service";
import { I18nService } from "../../core/i18n/i18n.service";
import { TECHNOLOGY_ICON_PATHS } from "./technology-icons.constant";

@Component({
  selector: "tanit-technology-inventory",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "./technology-inventory.component.html",
  styleUrls: ["./technology-inventory.component.scss"],
})
export class TechnologyInventoryComponent {
  readonly inventory = input.required<ProjectTechnologyInventory>();
  readonly workspaces = computed(() => this.inventory().filter((workspace) => workspace.technologies.length > 0 || workspace.observedHttp.length > 0));
  readonly i18n = inject(I18nService);
  private readonly externalLinks = inject(ExternalLinkService);

  async openLink(event: MouseEvent, url: string): Promise<void> {
    await this.externalLinks.open(event, url);
  }

  categoryLabel(kind: ProjectTechnologyInventory[number]["technologies"][number]["kind"]): string {
    switch (kind) {
      case "framework": return this.i18n.translate("technologies.framework");
      case "http-client": return this.i18n.translate("technologies.httpClient");
      case "language": return this.i18n.translate("technologies.language");
      case "library": return this.i18n.translate("technologies.library");
    }
  }

  iconPath(id: string): string | undefined {
    return TECHNOLOGY_ICON_PATHS[id];
  }

  evidenceSource(source: ProjectTechnologyInventory[number]["technologies"][number]["evidence"][number]["source"]): string {
    switch (source) {
      case "manifest": return this.i18n.translate("technologies.manifest");
      case "lockfile": return this.i18n.translate("technologies.lockfile");
      case "import": return this.i18n.translate("technologies.import");
      case "source-file": return this.i18n.translate("technologies.sourceFile");
    }
  }

  versionLabel(version: ProjectTechnologyInventory[number]["technologies"][number]["evidence"][number]["version"]): string {
    if (version.kind === "unknown") return this.i18n.translate("technologies.unknown");
    const label = version.kind === "declared"
      ? this.i18n.translate("technologies.declared")
      : this.i18n.translate("technologies.resolved");
    return `${label} ${version.value}`;
  }
}
