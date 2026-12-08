import { Injectable, inject } from "@angular/core";

import type { ProjectTechnologyInventory } from "../../../../../contracts/constants/core/project-technology.constant";
import type { ISnapshotSummary } from "../../../../../contracts/interfaces/core/application-api.interface";
import { HostBridgeClient } from "./host-bridge.client";
import { ServicesClient, type IServiceDetail } from "./services.client";

type ScopeCache<Value> = WeakMap<object, Map<string, Promise<Value>>>;

/** Reuses a request within one snapshot or comparison report, including simultaneous expansion. */
@Injectable({ providedIn: "root" })
export class TechnologyInventoryClient {
  private readonly bridge = inject(HostBridgeClient);
  private readonly services = inject(ServicesClient);
  private readonly inventories: ScopeCache<ProjectTechnologyInventory> = new WeakMap();
  private readonly serviceDetails: ScopeCache<IServiceDetail> = new WeakMap();

  inspect(scope: object, projectRoot: string): Promise<ProjectTechnologyInventory> {
    return this.remember(this.inventories, scope, projectRoot, async () => {
      const result = await this.bridge.request("client-candidates", {
        projectRoot, role: "frontend", includeTechnologies: true,
      });
      return result.technologyInventory ?? [];
    });
  }

  service(snapshot: ISnapshotSummary, serviceId: string): Promise<IServiceDetail> {
    return this.remember(this.serviceDetails, snapshot, serviceId, () =>
      this.services.detail(snapshot.projectRoot, serviceId));
  }

  private remember<Value>(
    cache: ScopeCache<Value>,
    scope: object,
    key: string,
    request: () => Promise<Value>,
  ): Promise<Value> {
    const entries = cache.get(scope) ?? new Map<string, Promise<Value>>();
    cache.set(scope, entries);
    const existing = entries.get(key);
    if (existing) return existing;
    const pending = request().catch((error: unknown) => {
      entries.delete(key);
      throw error;
    });
    entries.set(key, pending);
    return pending;
  }
}
