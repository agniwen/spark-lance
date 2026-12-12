ALTER TABLE `agent_sessions` ADD `last_used_at_ms` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `title_mode` text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
-- Existing versions used the first prompt line, truncated to 48 characters.
-- Keep other existing titles as user edits without sending them to an agent.
WITH first_lines AS (
  SELECT id, trim(substr(prompt, 1, instr(prompt || char(10), char(10)) - 1), char(13) || ' ') AS line
  FROM (
    SELECT id, (SELECT content FROM session_messages
      WHERE session_id = sessions.id AND role = 'user'
      ORDER BY created_at_ms, rowid LIMIT 1) AS prompt FROM sessions
  )
)
UPDATE sessions SET title_mode = 'manual'
WHERE title <> 'New session' AND title IS NOT (
  SELECT CASE WHEN length(line) > 48 THEN substr(line, 1, 48) || '…' ELSE line END
  FROM first_lines WHERE first_lines.id = sessions.id
);
