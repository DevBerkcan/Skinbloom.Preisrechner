-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "priceFrom" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "recurring" JSONB;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "dimensionLabel" TEXT DEFAULT 'Geschlecht',
ADD COLUMN     "dimensionOptions" TEXT[] DEFAULT ARRAY['Frau', 'Mann']::TEXT[],
ADD COLUMN     "industry" TEXT NOT NULL DEFAULT 'beauty',
ADD COLUMN     "terms" JSONB,
ADD COLUMN     "tier3At" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "tier5At" INTEGER NOT NULL DEFAULT 5;

-- AlterTable
ALTER TABLE "TenantService" ADD COLUMN     "isExample" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "minPrice" DOUBLE PRECISION,
ADD COLUMN     "priceFrom" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "priceType" TEXT NOT NULL DEFAULT 'tiered',
ADD COLUMN     "quantityMax" DOUBLE PRECISION,
ADD COLUMN     "quantityMin" DOUBLE PRECISION,
ADD COLUMN     "quantityStep" DOUBLE PRECISION,
ADD COLUMN     "recurringInterval" TEXT,
ADD COLUMN     "surchargePercent" DOUBLE PRECISION,
ADD COLUMN     "unit" TEXT;

-- CreateTable
CREATE TABLE "ServiceCondition" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceCondition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ServiceCondition_tenantId_idx" ON "ServiceCondition"("tenantId");

-- CreateIndex
CREATE INDEX "ServiceCondition_targetId_idx" ON "ServiceCondition"("targetId");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceCondition_serviceId_kind_targetId_key" ON "ServiceCondition"("serviceId", "kind", "targetId");

-- AddForeignKey
ALTER TABLE "ServiceCondition" ADD CONSTRAINT "ServiceCondition_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceCondition" ADD CONSTRAINT "ServiceCondition_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "TenantService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceCondition" ADD CONSTRAINT "ServiceCondition_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "TenantService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

