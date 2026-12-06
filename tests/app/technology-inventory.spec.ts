import { TestBed } from "@angular/core/testing";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { HostBridgeClient } from "../../packages/app/src/app/core/api/host-bridge.client";
import { TechnologyInventoryClient } from "../../packages/app/src/app/core/api/technology-inventory.client";
import { ProjectStore } from "../../packages/app/src/app/core/state/project.store";
import { CallTechnologyComponent } from "../../packages/app/src/app/shared/technology-inventory/call-technology.component";
import { ProjectTechnologiesComponent } from "../../packages/app/src/app/shared/technology-inventory/project-technologies.component";
import type { ProjectTechnologyInventory } from "../../packages/contracts/constants/core/project-technology.constant";
import type { ISnapshotSummary } from "../../packages/contracts/interfaces/core/application-api.interface";
import type { IClientUsage } from "../../packages/contracts/interfaces/core/client-consumption.interface";

const inventory: ProjectTechnologyInventory = [
  {
    relativePath: "apps/api",
    technologies: [{
      id: "laravel", label: "Laravel", kind: "framework", documentation: "https://laravel.com/docs",
      evidence: [{ source: "lockfile", file: "apps/api/composer.lock", version: { kind: "resolved", value: "v11.19.0" } }],
    }],
    observedHttp: [],
  },
  {
    relativePath: "apps/shop",
    technologies: [{
      id: "axios", label: "Axios", kind: "http-client", documentation: "https://axios-http.com/docs/intro",
      evidence: [
        { source: "manifest", file: "apps/shop/package.json", version: { kind: "declared", value: "^1.8" } },
        { source: "lockfile", file: "package-lock.json", version: { kind: "resolved", value: "1.8.1" } },
      ],
    }],
    observedHttp: [{ id: "axios", label: "Axios", documentation: null, file: "apps/shop/client.ts" }],
  },
];
const snapshot: ISnapshotSummary = {
  sessionId: "fixture", projectRoot: "/workspace", capturedAt: "2026-11-29T00:00:00Z",
  frameworks: ["laravel"], endpointCount: 2, serviceCount: 1, diagnostics: [],
};
const usage: IClientUsage = {
  location: { file: "apps/shop/client.ts", line: 1, column: 0 },
  evidence: { recognizer: "axios", callee: "http.get" },
  method: "GET", confidence: "high",
};

function toggle(root: HTMLElement): void {
  const details = root.querySelector("details");
  if (!details) throw new Error("No technology disclosure");
  details.open = !details.open;
  details.dispatchEvent(new Event("toggle"));
}

describe("project technology presentation", () => {
  const request = vi.fn();

  beforeEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    request.mockReset();
    TestBed.configureTestingModule({ providers: [{ provide: HostBridgeClient, useValue: { request } }] });
  });

  test("reuses one in-flight result per snapshot and retries an unavailable host", async () => {
    const client = TestBed.inject(TechnologyInventoryClient);
    request.mockRejectedValueOnce(new Error("Host unavailable")).mockResolvedValue({ technologyInventory: inventory });
    const first = client.inspect(snapshot, snapshot.projectRoot);
    expect(client.inspect(snapshot, snapshot.projectRoot)).toBe(first);
    await expect(first).rejects.toThrow("Host unavailable");
    await expect(client.inspect(snapshot, snapshot.projectRoot)).resolves.toEqual(inventory);
    await expect(client.inspect({ ...snapshot }, snapshot.projectRoot)).resolves.toEqual(inventory);
    expect(request).toHaveBeenCalledTimes(3);
    expect(request).toHaveBeenCalledWith("client-candidates", {
      projectRoot: snapshot.projectRoot, role: "frontend", includeTechnologies: true,
    });
  });

  test("discloses service workspace evidence and keeps another workspace's technology out", async () => {
    request.mockImplementation(async (name: string) => name === "service-detail"
      ? { service: { serviceId: "api", workspacePath: "apps/api", framework: "laravel", endpointCount: 2, transports: ["http"], operationCount: 2 } }
      : { technologyInventory: inventory });
    TestBed.inject(ProjectStore).summary.set(snapshot);
    const fixture = TestBed.createComponent(ProjectTechnologiesComponent);
    fixture.componentInstance.i18n.setLocale("es");
    fixture.componentRef.setInput("serviceId", "api");
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(request).not.toHaveBeenCalled();
    expect(root.textContent).toContain("Tecnologías y clientes HTTP");
    toggle(root);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.textContent).toContain("Reconocedor de backend aplicado: laravel");
    expect(root.textContent).toContain("Resuelta v11.19.0");
    expect(root.textContent).toContain("apps/api/composer.lock");
    expect(root.textContent).not.toContain("Axios");

    toggle(root);
    fixture.detectChanges();
    toggle(root);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(request).toHaveBeenCalledTimes(2);
  });

  test("distinguishes the observed call from the package version in its own workspace", async () => {
    request.mockResolvedValue({ technologyInventory: inventory });
    const fixture = TestBed.createComponent(CallTechnologyComponent);
    fixture.componentInstance.i18n.setLocale("en");
    fixture.componentRef.setInput("usage", usage);
    fixture.componentRef.setInput("scope", {});
    fixture.componentRef.setInput("projectRoot", snapshot.projectRoot);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(request).not.toHaveBeenCalled();
    expect(root.textContent).toContain("Request evidence · Axios");
    toggle(root);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain("Declared ^1.8");
    });
    expect(root.textContent).toContain("Observed call form http.get");
    expect(root.textContent).toContain("Resolved 1.8.1");
    expect(root.textContent).not.toContain("Laravel");
    expect(root.querySelector("a")?.getAttribute("href")).toBe("https://axios-http.com/docs/intro");

    fixture.componentRef.setInput("usage", { ...usage, evidence: { recognizer: "fetch", callee: "fetch" } });
    fixture.detectChanges();
    expect(root.textContent).toContain("Fetch API");
    expect(root.textContent).not.toContain("1.8.1");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
