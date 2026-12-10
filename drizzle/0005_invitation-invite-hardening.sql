PRAGMA foreign_keys=OFF;--> statement-breakpoint
-- Normalize emails and clamp invalid values before NOT NULL + CHECK + unique.
UPDATE `invitation` SET `email` = lower(trim(`email`));--> statement-breakpoint
UPDATE `invitation` SET `role` = 'member'
WHERE `role` IS NULL OR `role` NOT IN ('owner', 'admin', 'member');--> statement-breakpoint
UPDATE `invitation` SET `status` = 'canceled'
WHERE `status` NOT IN ('pending', 'accepted', 'rejected', 'canceled');--> statement-breakpoint
-- Keep the newest pending invite per org+email; cancel older duplicates.
UPDATE `invitation`
SET `status` = 'canceled'
WHERE `id` IN (
	SELECT `id` FROM (
		SELECT `id`, ROW_NUMBER() OVER (
			PARTITION BY `organization_id`, `email`
			ORDER BY `created_at` DESC, `id` DESC
		) AS `rn`
		FROM `invitation`
		WHERE `status` = 'pending'
	) AS `ranked`
	WHERE `rn` > 1
);--> statement-breakpoint
CREATE TABLE `__new_invitation` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`email` text NOT NULL,
	`role` text DEFAULT 'member' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`inviter_id` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`inviter_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT `invitation_status_check` CHECK(`status` IN ('pending', 'accepted', 'rejected', 'canceled')),
	CONSTRAINT `invitation_role_check` CHECK(`role` IN ('owner', 'admin', 'member'))
);
--> statement-breakpoint
INSERT INTO `__new_invitation`("id", "organization_id", "email", "role", "status", "expires_at", "created_at", "inviter_id") SELECT "id", "organization_id", "email", "role", "status", "expires_at", "created_at", "inviter_id" FROM `invitation`;--> statement-breakpoint
DROP TABLE `invitation`;--> statement-breakpoint
ALTER TABLE `__new_invitation` RENAME TO `invitation`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `invitation_organization_id_idx` ON `invitation` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `invitation_organization_id_email_pending_unique` ON `invitation` (`organization_id`,`email`) WHERE `status` = 'pending';
