-- AlterTable
ALTER TABLE `Expense` ADD COLUMN `cardholderId` VARCHAR(191) NULL,
    ADD COLUMN `merchantKey` VARCHAR(120) NULL,
    ADD COLUMN `merchantName` VARCHAR(120) NULL,
    ADD COLUMN `pendingReview` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `statementImportId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `Cardholder` (
    `id` VARCHAR(191) NOT NULL,
    `householdId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `normalizedName` VARCHAR(120) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `createdByStatementImportId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Cardholder_householdId_normalizedName_key`(`householdId`, `normalizedName`),
    UNIQUE INDEX `Cardholder_householdId_userId_key`(`householdId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CardAccount` (
    `id` VARCHAR(191) NOT NULL,
    `householdId` VARCHAR(191) NOT NULL,
    `issuer` VARCHAR(80) NOT NULL,
    `accountSuffix` VARCHAR(20) NULL,
    `primaryCardholderId` VARCHAR(191) NOT NULL,
    `identityKey` VARCHAR(200) NOT NULL,
    `alias` VARCHAR(80) NULL,
    `createdByStatementImportId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `CardAccount_householdId_issuer_identityKey_key`(`householdId`, `issuer`, `identityKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Card` (
    `id` VARCHAR(191) NOT NULL,
    `cardAccountId` VARCHAR(191) NOT NULL,
    `label` VARCHAR(60) NOT NULL,
    `network` VARCHAR(40) NULL,
    `lastFour` CHAR(4) NULL,
    `identityKey` VARCHAR(80) NOT NULL,
    `cardholderId` VARCHAR(191) NOT NULL,
    `additional` BOOLEAN NOT NULL DEFAULT false,
    `createdByStatementImportId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Card_cardAccountId_identityKey_key`(`cardAccountId`, `identityKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `StatementImport` (
    `id` VARCHAR(191) NOT NULL,
    `householdId` VARCHAR(191) NOT NULL,
    `startedByUserId` VARCHAR(191) NOT NULL,
    `kind` ENUM('PDF', 'IMAGES') NOT NULL,
    `fileName` VARCHAR(255) NOT NULL,
    `imageCount` INTEGER NOT NULL DEFAULT 0,
    `fileHash` CHAR(64) NOT NULL,
    `status` ENUM('PROCESSING', 'NEEDS_PASSWORD', 'READY_FOR_REVIEW', 'COMPLETED', 'FAILED') NOT NULL DEFAULT 'PROCESSING',
    `failureReason` VARCHAR(300) NULL,
    `failureCountsAgainstQuota` BOOLEAN NOT NULL DEFAULT true,
    `cardAccountId` VARCHAR(191) NULL,
    `closingDate` DATE NULL,
    `dueDate` DATE NULL,
    `declaredBalanceDueArs` DECIMAL(14, 2) NULL,
    `declaredBalanceDueUsd` DECIMAL(14, 2) NULL,
    `declaredPreviousBalanceArs` DECIMAL(14, 2) NULL,
    `declaredPreviousBalanceUsd` DECIMAL(14, 2) NULL,
    `declaredPaymentsArs` DECIMAL(14, 2) NULL,
    `declaredPaymentsUsd` DECIMAL(14, 2) NULL,
    `declaredChargesArs` DECIMAL(14, 2) NULL,
    `declaredChargesUsd` DECIMAL(14, 2) NULL,
    `extractedChargesArs` DECIMAL(14, 2) NULL,
    `extractedChargesUsd` DECIMAL(14, 2) NULL,
    `upcomingInstallmentTotals` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `finishedAt` DATETIME(3) NULL,
    `undoneAt` DATETIME(3) NULL,
    `dismissedAt` DATETIME(3) NULL,

    INDEX `StatementImport_householdId_status_idx`(`householdId`, `status`),
    INDEX `StatementImport_householdId_fileHash_idx`(`householdId`, `fileHash`),
    INDEX `StatementImport_cardAccountId_closingDate_idx`(`cardAccountId`, `closingDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `StatementLine` (
    `id` VARCHAR(191) NOT NULL,
    `statementImportId` VARCHAR(191) NOT NULL,
    `cardId` VARCHAR(191) NULL,
    `cardholderId` VARCHAR(191) NULL,
    `kind` ENUM('PURCHASE', 'INSTALLMENT', 'TAX', 'INTEREST', 'FEE', 'PAYMENT', 'REFUND', 'ADJUSTMENT') NOT NULL,
    `rawMerchant` VARCHAR(200) NOT NULL,
    `merchantName` VARCHAR(120) NOT NULL,
    `merchantKey` VARCHAR(120) NULL,
    `date` DATE NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `currency` ENUM('ARS', 'USD') NOT NULL,
    `installmentNumber` INTEGER NULL,
    `installmentCount` INTEGER NULL,
    `expenseId` VARCHAR(191) NULL,

    UNIQUE INDEX `StatementLine_expenseId_key`(`expenseId`),
    INDEX `StatementLine_statementImportId_idx`(`statementImportId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `UpcomingInstallment` (
    `id` VARCHAR(191) NOT NULL,
    `householdId` VARCHAR(191) NOT NULL,
    `cardAccountId` VARCHAR(191) NOT NULL,
    `merchantKey` VARCHAR(120) NULL,
    `merchantName` VARCHAR(120) NOT NULL,
    `purchaseDate` DATE NOT NULL,
    `number` INTEGER NOT NULL,
    `count` INTEGER NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `currency` ENUM('ARS', 'USD') NOT NULL,
    `expectedBillingMonth` DATE NOT NULL,
    `status` ENUM('PENDING', 'MISSING', 'DISMISSED') NOT NULL DEFAULT 'PENDING',
    `sourceStatementImportId` VARCHAR(191) NOT NULL,
    `consumedByStatementImportId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `UpcomingInstallment_cardAccountId_status_expectedBillingMont_idx`(`cardAccountId`, `status`, `expectedBillingMonth`),
    INDEX `UpcomingInstallment_householdId_status_idx`(`householdId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MerchantRule` (
    `id` VARCHAR(191) NOT NULL,
    `householdId` VARCHAR(191) NOT NULL,
    `merchantKey` VARCHAR(120) NOT NULL,
    `systemCategoryId` VARCHAR(191) NULL,
    `householdCategoryId` VARCHAR(191) NULL,
    `updatedByUserId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `MerchantRule_householdId_merchantKey_key`(`householdId`, `merchantKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `Expense_householdId_pendingReview_idx` ON `Expense`(`householdId`, `pendingReview`);

-- AddForeignKey
ALTER TABLE `Expense` ADD CONSTRAINT `Expense_statementImportId_fkey` FOREIGN KEY (`statementImportId`) REFERENCES `StatementImport`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Expense` ADD CONSTRAINT `Expense_cardholderId_fkey` FOREIGN KEY (`cardholderId`) REFERENCES `Cardholder`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Cardholder` ADD CONSTRAINT `Cardholder_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `Household`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Cardholder` ADD CONSTRAINT `Cardholder_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Cardholder` ADD CONSTRAINT `Cardholder_createdByStatementImportId_fkey` FOREIGN KEY (`createdByStatementImportId`) REFERENCES `StatementImport`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CardAccount` ADD CONSTRAINT `CardAccount_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `Household`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CardAccount` ADD CONSTRAINT `CardAccount_primaryCardholderId_fkey` FOREIGN KEY (`primaryCardholderId`) REFERENCES `Cardholder`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CardAccount` ADD CONSTRAINT `CardAccount_createdByStatementImportId_fkey` FOREIGN KEY (`createdByStatementImportId`) REFERENCES `StatementImport`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Card` ADD CONSTRAINT `Card_cardAccountId_fkey` FOREIGN KEY (`cardAccountId`) REFERENCES `CardAccount`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Card` ADD CONSTRAINT `Card_cardholderId_fkey` FOREIGN KEY (`cardholderId`) REFERENCES `Cardholder`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Card` ADD CONSTRAINT `Card_createdByStatementImportId_fkey` FOREIGN KEY (`createdByStatementImportId`) REFERENCES `StatementImport`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StatementImport` ADD CONSTRAINT `StatementImport_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `Household`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StatementImport` ADD CONSTRAINT `StatementImport_startedByUserId_fkey` FOREIGN KEY (`startedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StatementImport` ADD CONSTRAINT `StatementImport_cardAccountId_fkey` FOREIGN KEY (`cardAccountId`) REFERENCES `CardAccount`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StatementLine` ADD CONSTRAINT `StatementLine_statementImportId_fkey` FOREIGN KEY (`statementImportId`) REFERENCES `StatementImport`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StatementLine` ADD CONSTRAINT `StatementLine_cardId_fkey` FOREIGN KEY (`cardId`) REFERENCES `Card`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StatementLine` ADD CONSTRAINT `StatementLine_cardholderId_fkey` FOREIGN KEY (`cardholderId`) REFERENCES `Cardholder`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StatementLine` ADD CONSTRAINT `StatementLine_expenseId_fkey` FOREIGN KEY (`expenseId`) REFERENCES `Expense`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `UpcomingInstallment` ADD CONSTRAINT `UpcomingInstallment_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `Household`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `UpcomingInstallment` ADD CONSTRAINT `UpcomingInstallment_cardAccountId_fkey` FOREIGN KEY (`cardAccountId`) REFERENCES `CardAccount`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `UpcomingInstallment` ADD CONSTRAINT `UpcomingInstallment_sourceStatementImportId_fkey` FOREIGN KEY (`sourceStatementImportId`) REFERENCES `StatementImport`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `UpcomingInstallment` ADD CONSTRAINT `UpcomingInstallment_consumedByStatementImportId_fkey` FOREIGN KEY (`consumedByStatementImportId`) REFERENCES `StatementImport`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MerchantRule` ADD CONSTRAINT `MerchantRule_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `Household`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `MerchantRule` ADD CONSTRAINT `MerchantRule_systemCategoryId_fkey` FOREIGN KEY (`systemCategoryId`) REFERENCES `SystemExpenseCategory`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `MerchantRule` ADD CONSTRAINT `MerchantRule_householdCategoryId_fkey` FOREIGN KEY (`householdCategoryId`) REFERENCES `HouseholdExpenseCategory`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `MerchantRule` ADD CONSTRAINT `MerchantRule_updatedByUserId_fkey` FOREIGN KEY (`updatedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;



-- A Merchant Rule classifies under exactly one Expense Category (ADR 0004).
ALTER TABLE `MerchantRule` ADD CONSTRAINT `MerchantRule_exactly_one_category_check` CHECK ((`systemCategoryId` IS NULL) <> (`householdCategoryId` IS NULL));
