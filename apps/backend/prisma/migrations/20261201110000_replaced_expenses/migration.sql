-- CreateTable
CREATE TABLE `ReplacedExpense` (
    `id` VARCHAR(191) NOT NULL,
    `statementImportId` VARCHAR(191) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `currency` ENUM('ARS', 'USD') NOT NULL,
    `detail` VARCHAR(200) NULL,
    `occurredAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `householdId` VARCHAR(191) NOT NULL,
    `systemCategoryId` VARCHAR(191) NULL,
    `householdCategoryId` VARCHAR(191) NULL,
    `replacedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ReplacedExpense_statementImportId_idx`(`statementImportId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ReplacedExpense` ADD CONSTRAINT `ReplacedExpense_statementImportId_fkey` FOREIGN KEY (`statementImportId`) REFERENCES `StatementImport`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacedExpense` ADD CONSTRAINT `ReplacedExpense_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacedExpense` ADD CONSTRAINT `ReplacedExpense_systemCategoryId_fkey` FOREIGN KEY (`systemCategoryId`) REFERENCES `SystemExpenseCategory`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ReplacedExpense` ADD CONSTRAINT `ReplacedExpense_householdCategoryId_fkey` FOREIGN KEY (`householdCategoryId`) REFERENCES `HouseholdExpenseCategory`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

