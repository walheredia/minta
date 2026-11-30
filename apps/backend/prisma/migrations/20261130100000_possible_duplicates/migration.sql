-- CreateTable
CREATE TABLE `PossibleDuplicate` (
    `id` VARCHAR(191) NOT NULL,
    `statementImportId` VARCHAR(191) NOT NULL,
    `importedExpenseId` VARCHAR(191) NOT NULL,
    `manualExpenseId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `PossibleDuplicate_statementImportId_idx`(`statementImportId`),
    INDEX `PossibleDuplicate_manualExpenseId_idx`(`manualExpenseId`),
    UNIQUE INDEX `PossibleDuplicate_importedExpenseId_manualExpenseId_key`(`importedExpenseId`, `manualExpenseId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PossibleDuplicate` ADD CONSTRAINT `PossibleDuplicate_statementImportId_fkey` FOREIGN KEY (`statementImportId`) REFERENCES `StatementImport`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PossibleDuplicate` ADD CONSTRAINT `PossibleDuplicate_importedExpenseId_fkey` FOREIGN KEY (`importedExpenseId`) REFERENCES `Expense`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PossibleDuplicate` ADD CONSTRAINT `PossibleDuplicate_manualExpenseId_fkey` FOREIGN KEY (`manualExpenseId`) REFERENCES `Expense`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

