-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Invoice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enrollmentId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "periodStart" TEXT NOT NULL,
    "periodEnd" TEXT NOT NULL,
    "dueDate" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "originalAmount" INTEGER NOT NULL,
    "paidAmount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'UNPAID',
    "adjustReason" TEXT,
    "adjustedById" TEXT,
    "adjustedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Invoice_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Invoice_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Invoice" ("adjustReason", "adjustedAt", "adjustedById", "amount", "createdAt", "dueDate", "enrollmentId", "groupId", "id", "originalAmount", "periodEnd", "periodStart", "studentId") SELECT "adjustReason", "adjustedAt", "adjustedById", "amount", "createdAt", "dueDate", "enrollmentId", "groupId", "id", "originalAmount", "periodEnd", "periodStart", "studentId" FROM "Invoice";
DROP TABLE "Invoice";
ALTER TABLE "new_Invoice" RENAME TO "Invoice";
CREATE INDEX "Invoice_studentId_dueDate_idx" ON "Invoice"("studentId", "dueDate");
CREATE INDEX "Invoice_groupId_dueDate_idx" ON "Invoice"("groupId", "dueDate");
CREATE INDEX "Invoice_status_dueDate_idx" ON "Invoice"("status", "dueDate");
CREATE INDEX "Invoice_dueDate_idx" ON "Invoice"("dueDate");
CREATE UNIQUE INDEX "Invoice_enrollmentId_periodStart_key" ON "Invoice"("enrollmentId", "periodStart");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Payment_status_paidAt_idx" ON "Payment"("status", "paidAt");

-- CreateIndex
CREATE INDEX "Payment_receivedById_paidAt_idx" ON "Payment"("receivedById", "paidAt");

-- Data: the cancelled-payment status is now VOIDED
UPDATE "Payment" SET "status" = 'VOIDED' WHERE "status" = 'VOID';

-- Data: backfill the stored paid amount and base status of existing invoices from their allocations
UPDATE "Invoice" SET "paidAmount" = COALESCE((
  SELECT SUM(a."amount") FROM "PaymentAllocation" a JOIN "Payment" p ON p."id" = a."paymentId"
  WHERE a."invoiceId" = "Invoice"."id" AND p."status" = 'ACTIVE'), 0);
UPDATE "Invoice" SET "status" = CASE WHEN "amount" - "paidAmount" <= 0 THEN 'PAID' WHEN "paidAmount" > 0 THEN 'PARTIAL' ELSE 'UNPAID' END;
