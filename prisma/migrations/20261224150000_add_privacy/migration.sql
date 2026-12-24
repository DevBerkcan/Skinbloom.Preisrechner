-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "healthConsentAdminId" TEXT,
ADD COLUMN     "healthConsentAt" TIMESTAMP(3),
ADD COLUMN     "healthConsentVersion" TEXT,
ADD COLUMN     "healthInfo" TEXT;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "healthFieldEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "privacyNotice" TEXT,
ADD COLUMN     "retentionMonths" INTEGER;

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenantId" TEXT,
    "adminId" TEXT,
    "action" TEXT NOT NULL,
    "customerId" TEXT,
    "details" JSONB,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalPage" (
    "key" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "LegalPage_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_createdAt_idx" ON "AuditLog"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_customerId_idx" ON "AuditLog"("customerId");

