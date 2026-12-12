CREATE TABLE `agent_sessions` (
	`session_id` text NOT NULL,
	`panel_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`cwd` text NOT NULL,
	`acp_session_id` text NOT NULL,
	CONSTRAINT `agent_sessions_pk` PRIMARY KEY(`session_id`, `panel_id`, `provider_id`, `cwd`),
	CONSTRAINT `fk_agent_sessions_session_id_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `idx_session_messages_panel` ON `session_messages` (`session_id`,`panel_id`,`created_at_ms`);