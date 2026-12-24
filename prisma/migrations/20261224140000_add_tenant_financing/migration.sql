-- CreateTable
CREATE TABLE "TenantFinancing" (
    "tenantId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "provider" TEXT,
    "url" TEXT,
    "minAmountCents" INTEGER,
    "termsMonths" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "nominalRateBp" INTEGER,
    "effectiveRateBp" INTEGER,
    "legalText" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "TenantFinancing_pkey" PRIMARY KEY ("tenantId")
);

-- AddForeignKey
ALTER TABLE "TenantFinancing" ADD CONSTRAINT "TenantFinancing_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

