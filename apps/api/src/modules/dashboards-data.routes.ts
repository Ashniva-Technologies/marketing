/**
 * A workspace's own data for dashboards: uploaded CSV files, Google Sheets and connections.
 */
import { audit, DATASET_LIMITS, DatasetError, encryptSecret, EntitlementError, purposesOf, readDataset, refreshDataset, replaceDatasetRows } from "@ashniva/core";
import { prisma, Prisma } from "@ashniva/db";
import { can, planHasFeature, studioDatasetSchema, type DatasetKind, type PlanId, type StudioDatasetDTO } from "@ashniva/shared";
import { Router, type Request } from "express";
import { badRequest, forbidden, notFound, parse } from "../lib/errors";
import { requirePermission } from "../middleware/auth";

export const dashboardDataRouter: Router = Router({ mergeParams: true });

function requirePlan(req: Request) {
  if (!planHasFeature(req.org!.plan as PlanId, "dashboards")) throw new EntitlementError("FEATURE_LOCKED", "Dashboards are available on the Growth plan and above.");
}
const note = (req: Request, action: string, id: string, name: string) =>
  audit({ orgId: req.workspace!.orgId, workspaceId: req.workspace!.id, userId: req.userId, action, entityType: "studioDataset", entityId: id, entityName: name, ip: req.ip });

type Row = Prisma.StudioDatasetGetPayload<object>;
const dto = (d: Row): StudioDatasetDTO => ({ id: d.id, name: d.name, kind: d.kind as DatasetKind, rowCount: d.rowCount, columns: d.columns as StudioDatasetDTO["columns"], lastError: d.lastError, updatedAt: d.updatedAt.toISOString() });

const asBadRequest = (err: unknown): never => {
  if (err instanceof DatasetError) throw badRequest(err.message);
  throw err;
};

/** A connection reaches outside systems with a stored key, so it takes the same right as other integrations. */
function requireConnectRight(req: Request) {
  if (!can(req.membership!.role, "integrations:manage")) throw forbidden("Only an owner or admin can manage data connections.");
}

dashboardDataRouter.get("/studio/datasets", requirePermission("dashboards:edit"), async (req, res) => {
  const list = await prisma.studioDataset.findMany({ where: { workspaceId: req.workspace!.id }, orderBy: { name: "asc" } });
  const bigquery = can(req.membership!.role, "integrations:manage")
    ? (await prisma.dataConnection.findMany({ where: { orgId: req.org!.id, kind: "GOOGLE_EXPORT", status: "ACTIVE" }, select: { id: true, externalUserName: true, scopes: true } }))
        .filter((c) => purposesOf(c.scopes).includes("BIGQUERY"))
        .map((c) => ({ id: c.id, label: c.externalUserName ?? "Google account" }))
    : [];
  res.json({ datasets: list.map(dto), bigquery });
});

dashboardDataRouter.post("/studio/datasets", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const body = parse(studioDatasetSchema, req.body);
  if (body.connect) requireConnectRight(req);
  const workspaceId = req.workspace!.id;
  if ((await prisma.studioDataset.count({ where: { workspaceId } })) >= DATASET_LIMITS.sets) throw badRequest(`At most ${DATASET_LIMITS.sets} data sets.`);
  if (await prisma.studioDataset.findFirst({ where: { workspaceId, name: body.name } })) throw badRequest("A data set with this name already exists.");
  const parsed = await readDataset(req.workspace!, body).catch(asBadRequest);
  const made = await prisma.$transaction(async (tx) => {
    const d = await tx.studioDataset.create({
      data: {
        workspaceId,
        name: body.name,
        kind: body.connect?.type ?? (body.sheetUrl ? "sheet" : "csv"),
        sheetUrl: body.sheetUrl ?? null,
        config: body.connect ? encryptSecret(JSON.stringify(body.connect)) : null,
        checkedAt: new Date(),
        columns: parsed.columns,
        rowCount: parsed.rows.length,
      },
    });
    await replaceDatasetRows(tx, d.id, parsed.rows);
    return d;
  });
  await note(req, "dashboard.data_added", made.id, made.name);
  res.status(201).json({ ...dto(made), skipped: parsed.skipped });
});

/** Reads a sheet or connection again. */
dashboardDataRouter.post("/studio/datasets/:id/refresh", requirePermission("dashboards:edit"), async (req, res) => {
  requirePlan(req);
  const d = await prisma.studioDataset.findFirst({ where: { id: String(req.params.id), workspaceId: req.workspace!.id } });
  if (!d) throw notFound("Data set");
  if (d.kind === "csv") throw badRequest("An uploaded file can't be read again. Upload the CSV as a new data set.");
  res.json(dto(await refreshDataset(d.id).catch(asBadRequest)));
});

dashboardDataRouter.delete("/studio/datasets/:id", requirePermission("dashboards:edit"), async (req, res) => {
  const d = await prisma.studioDataset.findFirst({ where: { id: String(req.params.id), workspaceId: req.workspace!.id } });
  if (!d) throw notFound("Data set");
  if (d.config) requireConnectRight(req);
  await prisma.studioDataset.delete({ where: { id: d.id } });
  await note(req, "dashboard.data_removed", d.id, d.name);
  res.status(204).end();
});
