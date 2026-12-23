-- CreateTable
CREATE TABLE "CardAccess" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "showDueDate" BOOLEAN NOT NULL DEFAULT false,
    "showLimit" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CardAccess_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CardAccess_userId_idx" ON "CardAccess"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CardAccess_cardId_userId_key" ON "CardAccess"("cardId", "userId");

-- AddForeignKey
ALTER TABLE "CardAccess" ADD CONSTRAINT "CardAccess_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "CreditCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardAccess" ADD CONSTRAINT "CardAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
