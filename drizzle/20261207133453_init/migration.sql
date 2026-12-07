CREATE TABLE IF NOT EXISTS `project_roots` (
	`project_id` text NOT NULL,
	`position` integer NOT NULL,
	`path` text NOT NULL,
	CONSTRAINT `project_roots_pk` PRIMARY KEY(`project_id`, `position`),
	CONSTRAINT `fk_project_roots_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `projects` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`default_env_mode` text DEFAULT 'local' NOT NULL,
	`position` integer NOT NULL,
	`created_at_ms` integer NOT NULL,
	`updated_at_ms` integer NOT NULL,
	`archived_at_ms` integer
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `session_messages` (
	`id` text PRIMARY KEY,
	`session_id` text NOT NULL,
	`panel_id` text NOT NULL,
	`role` text NOT NULL,
	`content` text NOT NULL,
	`created_at_ms` integer NOT NULL,
	CONSTRAINT `fk_session_messages_session_id_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `sessions` (
	`id` text PRIMARY KEY,
	`project_id` text,
	`title` text NOT NULL,
	`env_mode` text DEFAULT 'local' NOT NULL,
	`env_locked` integer DEFAULT false NOT NULL,
	`cwd` text,
	`worktree_path` text,
	`branch` text,
	`layout_json` text NOT NULL,
	`active_panel_id` text NOT NULL,
	`created_at_ms` integer NOT NULL,
	`updated_at_ms` integer NOT NULL,
	`archived_at_ms` integer,
	CONSTRAINT `fk_sessions_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_projects_position` ON `projects` (`position`,`id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_sessions_project` ON `sessions` (`project_id`,`archived_at_ms`,"updated_at_ms" desc);