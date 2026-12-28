-- DropIndex
DROP INDEX "agreement_versions_agreementId_idx";

-- DropIndex
DROP INDEX "commercial_rule_versions_commercialRuleId_idx";

-- AlterTable
ALTER TABLE "agreement_versions" ADD COLUMN     "contentEditorIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "commercial_rule_versions" ADD COLUMN     "contentEditorIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "decisions" ADD COLUMN     "contentEditorIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "outcomes" ADD COLUMN     "contentEditorIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "submittedById" TEXT,
ADD COLUMN     "verifiedById" TEXT;

-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN     "sessionId" TEXT NOT NULL DEFAULT (gen_random_uuid())::text;
-- The default gives each token issued before sessions had an id a session of its own.

-- AlterTable
ALTER TABLE "import_rows" ADD COLUMN     "reasonCode" TEXT,
ADD COLUMN     "reasonParams" JSONB;

-- Simultaneous drafts could be given the same number. Renumber, in the order
-- they were drafted, only the agreements and rules that have a repeat; the
-- unique indexes below would otherwise fail on them.
WITH "renumbered" AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "agreementId" ORDER BY "versionNumber", "createdAt", "id"
  ) AS "n"
  FROM "agreement_versions"
  WHERE "agreementId" IN (
    SELECT "agreementId" FROM "agreement_versions"
    GROUP BY "agreementId", "versionNumber" HAVING COUNT(*) > 1
  )
)
UPDATE "agreement_versions" v SET "versionNumber" = r."n"
FROM "renumbered" r WHERE v."id" = r."id";

WITH "renumbered" AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "commercialRuleId" ORDER BY "versionNumber", "createdAt", "id"
  ) AS "n"
  FROM "commercial_rule_versions"
  WHERE "commercialRuleId" IN (
    SELECT "commercialRuleId" FROM "commercial_rule_versions"
    GROUP BY "commercialRuleId", "versionNumber" HAVING COUNT(*) > 1
  )
)
UPDATE "commercial_rule_versions" v SET "versionNumber" = r."n"
FROM "renumbered" r WHERE v."id" = r."id";

-- Earlier edits were not recorded per person. The creator is certain, and for
-- records still open the last writer is the best evidence there is.
UPDATE "agreement_versions" SET "contentEditorIds" =
  CASE WHEN "approvalStatus" = 'DRAFT' AND "updatedById" <> "createdById"
    THEN ARRAY["createdById", "updatedById"] ELSE ARRAY["createdById"] END;
UPDATE "decisions" SET "contentEditorIds" =
  CASE WHEN "status" = 'PENDING_APPROVAL' AND "updatedById" <> "createdById"
    THEN ARRAY["createdById", "updatedById"] ELSE ARRAY["createdById"] END;
UPDATE "outcomes" SET "contentEditorIds" =
  CASE WHEN "status" = 'DRAFT' AND "updatedById" <> "createdById"
    THEN ARRAY["createdById", "updatedById"] ELSE ARRAY["createdById"] END;
-- Running a test also set `updatedById` on a rule version, so only its creator counts.
UPDATE "commercial_rule_versions" SET "contentEditorIds" = ARRAY["createdById"];

-- The audit trail knows who submitted and who verified; the outcome did not.
UPDATE "outcomes" o SET "submittedById" = a."actorId"
FROM (
  SELECT DISTINCT ON ("objectId") "objectId", "actorId" FROM "audit_events"
  WHERE "action" = 'outcome_submitted' AND "actorId" IS NOT NULL
  ORDER BY "objectId", "createdAt" DESC
) a
WHERE a."objectId" = o."id" AND o."submittedAt" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "users" u WHERE u."id" = a."actorId");
UPDATE "outcomes" o SET "verifiedById" = a."actorId"
FROM (
  SELECT DISTINCT ON ("objectId") "objectId", "actorId" FROM "audit_events"
  WHERE "action" = 'outcome_verified' AND "actorId" IS NOT NULL
  ORDER BY "objectId", "createdAt" DESC
) a
WHERE a."objectId" = o."id" AND o."status" = 'VERIFIED'
  AND EXISTS (SELECT 1 FROM "users" u WHERE u."id" = a."actorId");
-- Rejecting an outcome, or asking for more, used to stamp a verification time.
UPDATE "outcomes" SET "verifiedAt" = NULL WHERE "status" <> 'VERIFIED';

-- CreateTable
CREATE TABLE "ecosystem_graph_snapshots" (
    "tenantId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "graph" JSONB NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ecosystem_graph_snapshots_pkey" PRIMARY KEY ("tenantId")
);

-- CreateIndex
CREATE INDEX "account_similarity_edges_sourceAccountId_idx" ON "account_similarity_edges"("sourceAccountId");

-- CreateIndex
CREATE INDEX "account_similarity_edges_targetAccountId_idx" ON "account_similarity_edges"("targetAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "agreement_versions_agreementId_versionNumber_key" ON "agreement_versions"("agreementId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_rule_versions_commercialRuleId_versionNumber_key" ON "commercial_rule_versions"("commercialRuleId", "versionNumber");

-- CreateIndex
CREATE INDEX "refresh_tokens_sessionId_idx" ON "refresh_tokens"("sessionId");

-- AddForeignKey
ALTER TABLE "ecosystem_graph_snapshots" ADD CONSTRAINT "ecosystem_graph_snapshots_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outcomes" ADD CONSTRAINT "outcomes_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outcomes" ADD CONSTRAINT "outcomes_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "account_similarity_edges_tenantId_sourceAccountId_targetAccount" RENAME TO "account_similarity_edges_tenantId_sourceAccountId_targetAcc_key";

