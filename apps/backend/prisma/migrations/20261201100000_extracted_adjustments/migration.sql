-- AlterTable
ALTER TABLE `StatementImport` ADD COLUMN `extractedAdjustmentsArs` DECIMAL(14, 2) NULL,
    ADD COLUMN `extractedAdjustmentsUsd` DECIMAL(14, 2) NULL;

