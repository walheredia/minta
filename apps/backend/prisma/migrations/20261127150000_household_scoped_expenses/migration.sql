-- Every Expense belongs to the recording User's Household (ADR 0006).

-- DropForeignKey
ALTER TABLE `Expense` DROP FOREIGN KEY `Expense_householdId_fkey`;

-- Backfill: until now Expenses were created with householdId = NULL. Each User
-- belongs to exactly one Household (ADR 0005), so the recorder's membership
-- determines the Household unambiguously.
UPDATE `Expense` e
  JOIN `HouseholdMember` m ON m.`userId` = e.`userId`
  SET e.`householdId` = m.`householdId`
  WHERE e.`householdId` IS NULL;

-- AlterTable: the Personal / Shared distinction is gone; every Expense is visible
-- to the whole Household, so the visibility column (and its enum) is dropped.
ALTER TABLE `Expense` DROP COLUMN `visibility`,
    MODIFY `householdId` VARCHAR(191) NOT NULL;

-- AddForeignKey
ALTER TABLE `Expense` ADD CONSTRAINT `Expense_householdId_fkey` FOREIGN KEY (`householdId`) REFERENCES `Household`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
