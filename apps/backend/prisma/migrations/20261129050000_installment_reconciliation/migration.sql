-- AlterTable
ALTER TABLE `UpcomingInstallment` ADD COLUMN `markedMissingByStatementImportId` VARCHAR(191) NULL,
    MODIFY `status` ENUM('PENDING', 'MISSING', 'DISMISSED', 'BILLED') NOT NULL DEFAULT 'PENDING';

-- CreateIndex
CREATE INDEX `UpcomingInstallment_cardAccountId_merchantKey_purchaseDate_idx` ON `UpcomingInstallment`(`cardAccountId`, `merchantKey`, `purchaseDate`);

-- AddForeignKey
ALTER TABLE `UpcomingInstallment` ADD CONSTRAINT `UpcomingInstallment_markedMissingByStatementImportId_fkey` FOREIGN KEY (`markedMissingByStatementImportId`) REFERENCES `StatementImport`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

