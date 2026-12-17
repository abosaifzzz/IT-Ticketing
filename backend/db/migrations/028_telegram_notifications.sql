-- Telegram delivery of ticket notifications. A user links one Telegram chat through a short-lived one-time code.
-- Messages are queued in the same transaction as the in-app notification and sent by the API process afterwards.
-- Note: the migration runner splits on semicolons, so comments must not contain them.
CREATE TABLE telegram_links (
  account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  chat_id BIGINT NOT NULL,
  telegram_name VARCHAR(160) NULL,
  linked_at DATETIME(3) NOT NULL,
  UNIQUE KEY telegram_links_chat_uq (chat_id),
  CONSTRAINT telegram_links_account_fk FOREIGN KEY (account_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE telegram_link_codes (
  code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  account_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  KEY telegram_link_codes_account_idx (account_id),
  CONSTRAINT telegram_link_codes_account_fk FOREIGN KEY (account_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE telegram_outbox (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  notification_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  chat_id BIGINT NOT NULL,
  message_text VARCHAR(4000) NOT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  next_attempt_at DATETIME(3) NOT NULL,
  sent_at DATETIME(3) NULL,
  failed_at DATETIME(3) NULL,
  last_error VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL,
  UNIQUE KEY telegram_outbox_notification_uq (notification_id),
  KEY telegram_outbox_due_idx (sent_at, failed_at, next_attempt_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE telegram_state (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  update_offset BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO telegram_state (id, update_offset) VALUES (1, 0);
