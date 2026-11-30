CREATE TABLE `extra_class_members` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`extra_class_id` text NOT NULL,
	`student_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`extra_class_id`) REFERENCES `extra_classes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `extra_class_members_unique` ON `extra_class_members` (`extra_class_id`,`student_id`);--> statement-breakpoint
CREATE INDEX `extra_class_members_student_idx` ON `extra_class_members` (`organization_id`,`student_id`);--> statement-breakpoint
CREATE TABLE `extra_class_teachers` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`extra_class_id` text NOT NULL,
	`teacher_id` text NOT NULL,
	`role` text DEFAULT 'MEMBER' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`extra_class_id`) REFERENCES `extra_classes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `extra_class_teachers_unique` ON `extra_class_teachers` (`extra_class_id`,`teacher_id`);--> statement-breakpoint
CREATE TABLE `extra_classes` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`academic_year_id` text,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`academic_year_id`) REFERENCES `academic_years`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `extra_classes_org_name` ON `extra_classes` (`organization_id`,`name`);