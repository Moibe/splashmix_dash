CREATE TABLE `ajuste` (
	`clave` text PRIMARY KEY NOT NULL,
	`valor` text NOT NULL,
	`quien` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `uso_gratis` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uid` text NOT NULL,
	`ip` text NOT NULL,
	`tarea` text NOT NULL,
	`estado` text NOT NULL,
	`dia` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `uso_gratis_uid` ON `uso_gratis` (`uid`);--> statement-breakpoint
CREATE INDEX `uso_gratis_dia_ip` ON `uso_gratis` (`dia`,`ip`);