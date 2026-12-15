PRAGMA foreign_keys=OFF;
--> statement-breakpoint
CREATE TABLE new_chats (id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, archived INTEGER DEFAULT 0);
--> statement-breakpoint
INSERT INTO new_chats(id, title) SELECT id, title FROM chats;
--> statement-breakpoint
DROP TABLE chats;
--> statement-breakpoint
ALTER TABLE new_chats RENAME TO chats;
--> statement-breakpoint
PRAGMA foreign_keys=ON;
