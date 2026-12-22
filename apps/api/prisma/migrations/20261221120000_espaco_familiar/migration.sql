-- CreateEnum
CREATE TYPE "MemberRole" AS ENUM ('OWNER', 'EDITOR', 'COLLABORATOR', 'VIEWER');

-- CreateEnum
CREATE TYPE "ChangeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "Space" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nextSettlementNumber" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Space_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "MemberRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ViewGrant" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ViewGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaceInvite" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "invitedById" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "personId" TEXT,
    "role" "MemberRole" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" "InviteStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedByUserId" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpaceInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRequest" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "obligationId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "status" "ChangeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeRequest_pkey" PRIMARY KEY ("id")
);

-- Espaço da família.
--
-- Até aqui os cadastros pertenciam a um usuário. A partir daqui pertencem a um espaço, e todo
-- usuário existente vira dono de um espaço só dele: quem usava o sistema sozinho continua
-- vendo exatamente o que via, e o `ownerId` antigo passa a dizer só quem cadastrou.

ALTER TABLE "User" ADD COLUMN "defaultSpaceId" TEXT;
UPDATE "User" SET "defaultSpaceId" = gen_random_uuid()::text;

INSERT INTO "Space" ("id", "name", "nextSettlementNumber", "createdAt", "updatedAt")
SELECT "defaultSpaceId", 'Casa de ' || split_part("name", ' ', 1), "nextSettlementNumber", now(), now()
FROM "User";

INSERT INTO "Member" ("id", "spaceId", "userId", "role", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, "defaultSpaceId", "id", 'OWNER', now(), now()
FROM "User";

ALTER TABLE "BankAccount" ADD COLUMN "spaceId" TEXT;
UPDATE "BankAccount" AS t SET "spaceId" = u."defaultSpaceId" FROM "User" AS u WHERE u."id" = t."ownerId";
ALTER TABLE "BankAccount" ALTER COLUMN "spaceId" SET NOT NULL;

ALTER TABLE "Category" ADD COLUMN "spaceId" TEXT;
UPDATE "Category" AS t SET "spaceId" = u."defaultSpaceId" FROM "User" AS u WHERE u."id" = t."ownerId";
ALTER TABLE "Category" ALTER COLUMN "spaceId" SET NOT NULL;

ALTER TABLE "CreditCard" ADD COLUMN "spaceId" TEXT;
UPDATE "CreditCard" AS t SET "spaceId" = u."defaultSpaceId" FROM "User" AS u WHERE u."id" = t."ownerUserId";
ALTER TABLE "CreditCard" ALTER COLUMN "spaceId" SET NOT NULL;

ALTER TABLE "Group" ADD COLUMN "spaceId" TEXT;
UPDATE "Group" AS t SET "spaceId" = u."defaultSpaceId" FROM "User" AS u WHERE u."id" = t."ownerUserId";
ALTER TABLE "Group" ALTER COLUMN "spaceId" SET NOT NULL;

ALTER TABLE "Merchant" ADD COLUMN "spaceId" TEXT;
UPDATE "Merchant" AS t SET "spaceId" = u."defaultSpaceId" FROM "User" AS u WHERE u."id" = t."ownerId";
ALTER TABLE "Merchant" ALTER COLUMN "spaceId" SET NOT NULL;

ALTER TABLE "ParticipantSettlement" ADD COLUMN "spaceId" TEXT;
UPDATE "ParticipantSettlement" AS t SET "spaceId" = u."defaultSpaceId" FROM "User" AS u WHERE u."id" = t."ownerId";
ALTER TABLE "ParticipantSettlement" ALTER COLUMN "spaceId" SET NOT NULL;

ALTER TABLE "Person" ADD COLUMN "spaceId" TEXT;
UPDATE "Person" AS t SET "spaceId" = u."defaultSpaceId" FROM "User" AS u WHERE u."id" = t."ownerId";
ALTER TABLE "Person" ALTER COLUMN "spaceId" SET NOT NULL;

ALTER TABLE "Recurrence" ADD COLUMN "spaceId" TEXT;
UPDATE "Recurrence" AS t SET "spaceId" = u."defaultSpaceId" FROM "User" AS u WHERE u."id" = t."ownerUserId";
ALTER TABLE "Recurrence" ALTER COLUMN "spaceId" SET NOT NULL;

ALTER TABLE "SettlementSchedule" ADD COLUMN "spaceId" TEXT;
UPDATE "SettlementSchedule" AS t SET "spaceId" = u."defaultSpaceId" FROM "User" AS u WHERE u."id" = t."ownerId";
ALTER TABLE "SettlementSchedule" ALTER COLUMN "spaceId" SET NOT NULL;

-- DropIndex
DROP INDEX "BankAccount_ownerId_archived_idx";

-- DropIndex
DROP INDEX "BankAccount_ownerId_name_key";

-- DropIndex
DROP INDEX "Category_ownerId_archived_idx";

-- DropIndex
DROP INDEX "Category_ownerId_name_key";

-- DropIndex
DROP INDEX "Merchant_ownerId_descriptionKey_key";

-- DropIndex
DROP INDEX "ParticipantSettlement_ownerId_number_key";

-- DropIndex
DROP INDEX "ParticipantSettlement_ownerId_personId_month_idx";

-- DropIndex
DROP INDEX "Person_ownerId_userId_key";

-- DropIndex
DROP INDEX "SettlementSchedule_ownerId_active_idx";

-- CreateIndex
CREATE INDEX "Member_userId_idx" ON "Member"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Member_spaceId_userId_key" ON "Member"("spaceId", "userId");

-- CreateIndex
CREATE INDEX "ViewGrant_spaceId_toUserId_idx" ON "ViewGrant"("spaceId", "toUserId");

-- CreateIndex
CREATE UNIQUE INDEX "ViewGrant_spaceId_fromUserId_toUserId_key" ON "ViewGrant"("spaceId", "fromUserId", "toUserId");

-- CreateIndex
CREATE UNIQUE INDEX "SpaceInvite_tokenHash_key" ON "SpaceInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "SpaceInvite_spaceId_status_idx" ON "SpaceInvite"("spaceId", "status");

-- CreateIndex
CREATE INDEX "ChangeRequest_spaceId_status_idx" ON "ChangeRequest"("spaceId", "status");

-- CreateIndex
CREATE INDEX "ChangeRequest_obligationId_idx" ON "ChangeRequest"("obligationId");

-- CreateIndex
CREATE INDEX "BankAccount_spaceId_archived_idx" ON "BankAccount"("spaceId", "archived");

-- CreateIndex
CREATE UNIQUE INDEX "BankAccount_spaceId_name_key" ON "BankAccount"("spaceId", "name");

-- CreateIndex
CREATE INDEX "Category_spaceId_archived_idx" ON "Category"("spaceId", "archived");

-- CreateIndex
CREATE UNIQUE INDEX "Category_spaceId_name_key" ON "Category"("spaceId", "name");

-- CreateIndex
CREATE INDEX "CreditCard_spaceId_idx" ON "CreditCard"("spaceId");

-- CreateIndex
CREATE INDEX "Group_spaceId_idx" ON "Group"("spaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Merchant_spaceId_descriptionKey_key" ON "Merchant"("spaceId", "descriptionKey");

-- CreateIndex
CREATE INDEX "ParticipantSettlement_spaceId_personId_month_idx" ON "ParticipantSettlement"("spaceId", "personId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "ParticipantSettlement_spaceId_number_key" ON "ParticipantSettlement"("spaceId", "number");

-- CreateIndex
CREATE INDEX "Person_spaceId_idx" ON "Person"("spaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Person_spaceId_userId_key" ON "Person"("spaceId", "userId");

-- CreateIndex
CREATE INDEX "Recurrence_spaceId_active_idx" ON "Recurrence"("spaceId", "active");

-- CreateIndex
CREATE INDEX "SettlementSchedule_spaceId_active_idx" ON "SettlementSchedule"("spaceId", "active");

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ViewGrant" ADD CONSTRAINT "ViewGrant_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ViewGrant" ADD CONSTRAINT "ViewGrant_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ViewGrant" ADD CONSTRAINT "ViewGrant_toUserId_fkey" FOREIGN KEY ("toUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaceInvite" ADD CONSTRAINT "SpaceInvite_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaceInvite" ADD CONSTRAINT "SpaceInvite_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaceInvite" ADD CONSTRAINT "SpaceInvite_acceptedByUserId_fkey" FOREIGN KEY ("acceptedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaceInvite" ADD CONSTRAINT "SpaceInvite_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_obligationId_fkey" FOREIGN KEY ("obligationId") REFERENCES "Obligation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_defaultSpaceId_fkey" FOREIGN KEY ("defaultSpaceId") REFERENCES "Space"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Person" ADD CONSTRAINT "Person_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recurrence" ADD CONSTRAINT "Recurrence_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCard" ADD CONSTRAINT "CreditCard_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Group" ADD CONSTRAINT "Group_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Merchant" ADD CONSTRAINT "Merchant_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParticipantSettlement" ADD CONSTRAINT "ParticipantSettlement_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementSchedule" ADD CONSTRAINT "SettlementSchedule_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "Installment_cardId_descriptionKey_installments_firstMonth_amoun" RENAME TO "Installment_cardId_descriptionKey_installments_firstMonth_a_key";

