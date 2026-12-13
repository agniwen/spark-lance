CREATE TABLE `unread_replies` (
	`session_id` text NOT NULL,
	`panel_id` text NOT NULL,
	`turn_id` text NOT NULL,
	CONSTRAINT `unread_replies_pk` PRIMARY KEY(`session_id`, `panel_id`),
	CONSTRAINT `fk_unread_replies_session_id_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE
);
