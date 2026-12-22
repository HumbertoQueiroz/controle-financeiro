-- AlterTable
ALTER TABLE "GroupExpense" ADD COLUMN     "createdByUserId" TEXT;

-- CreateIndex
CREATE INDEX "GroupExpense_createdByUserId_idx" ON "GroupExpense"("createdByUserId");

-- AddForeignKey
ALTER TABLE "GroupExpense" ADD CONSTRAINT "GroupExpense_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
