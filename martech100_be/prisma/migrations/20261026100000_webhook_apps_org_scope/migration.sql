-- AlterTable
ALTER TABLE `webhook_apps` ADD COLUMN `org_id` VARCHAR(36) NULL;

-- CreateIndex
CREATE INDEX `webhook_apps_org_id_idx` ON `webhook_apps`(`org_id`);

-- AddForeignKey
ALTER TABLE `webhook_apps` ADD CONSTRAINT `webhook_apps_org_id_fkey` FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
