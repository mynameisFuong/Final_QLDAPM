-- Customer tagging and pinned inbox threads.
--
-- Tags live in their own table rather than the free-text `customers.tags`
-- JSON column so a label can be renamed or recoloured in one place and so
-- filtering by tag is an indexed join instead of a JSON scan. The old column
-- is deliberately left in place — dropping it is a separate, destructive
-- decision once its contents are confirmed disposable.

-- CreateTable
CREATE TABLE `tags` (
    `id` VARCHAR(36) NOT NULL,
    `page_id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `color` VARCHAR(7) NOT NULL DEFAULT '#2563EB',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `tags_page_id_name_key`(`page_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customer_tags` (
    `customer_id` VARCHAR(36) NOT NULL,
    `tag_id` VARCHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `customer_tags_tag_id_idx`(`tag_id`),
    PRIMARY KEY (`customer_id`, `tag_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `tags` ADD CONSTRAINT `tags_page_id_fkey`
    FOREIGN KEY (`page_id`) REFERENCES `facebook_pages`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_tags` ADD CONSTRAINT `customer_tags_customer_id_fkey`
    FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_tags` ADD CONSTRAINT `customer_tags_tag_id_fkey`
    FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: pin a thread to the top of the inbox. A timestamp, not a
-- boolean, so several pinned threads keep a stable order.
ALTER TABLE `conversations`
    ADD COLUMN `pinned_at` DATETIME(3) NULL;
