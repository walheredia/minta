-- CreateTable
CREATE TABLE `StatementPayment` (
    `id` VARCHAR(191) NOT NULL,
    `statementImportId` VARCHAR(191) NOT NULL,
    `amountArs` DECIMAL(14, 2) NULL,
    `amountUsd` DECIMAL(14, 2) NULL,
    `kind` ENUM('FULL', 'PARTIAL') NOT NULL,
    `paidOn` DATE NOT NULL,
    `recordedByUserId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `StatementPayment_statementImportId_key`(`statementImportId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `StatementPayment` ADD CONSTRAINT `StatementPayment_statementImportId_fkey` FOREIGN KEY (`statementImportId`) REFERENCES `StatementImport`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `StatementPayment` ADD CONSTRAINT `StatementPayment_recordedByUserId_fkey` FOREIGN KEY (`recordedByUserId`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
