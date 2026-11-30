CREATE TABLE `extra_class_activities` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`extra_class_id` text NOT NULL,
	`title` text NOT NULL,
	`activity_date` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'DRAFT' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`submitted_at` integer,
	`reviewed_at` integer,
	`reviewed_by` text,
	`review_comment` text,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`extra_class_id`) REFERENCES `extra_classes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `extra_class_activities_status_idx` ON `extra_class_activities` (`organization_id`,`status`);--> statement-breakpoint
CREATE INDEX `extra_class_activities_extra_class_idx` ON `extra_class_activities` (`extra_class_id`);--> statement-breakpoint
CREATE TABLE `extra_class_activity_records` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`extra_class_activity_id` text NOT NULL,
	`student_id` text NOT NULL,
	`student_name_snapshot` text,
	`student_code_snapshot` text,
	`punctuality` text,
	`performance` text,
	`participation` text,
	`conduct` text,
	`comment` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`extra_class_activity_id`) REFERENCES `extra_class_activities`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `extra_class_activity_records_unique` ON `extra_class_activity_records` (`extra_class_activity_id`,`student_id`);--> statement-breakpoint
CREATE INDEX `extra_class_activity_records_student_idx` ON `extra_class_activity_records` (`organization_id`,`student_id`);