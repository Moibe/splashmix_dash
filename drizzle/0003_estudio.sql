CREATE TABLE `bandera_cambio` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`clave` text NOT NULL,
	`valor` text NOT NULL,
	`quien` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `bandera_cambio_clave` ON `bandera_cambio` (`clave`);--> statement-breakpoint
CREATE TABLE `momento` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uid` text NOT NULL,
	`tipo` text NOT NULL,
	`datos` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `momento_uid` ON `momento` (`uid`);--> statement-breakpoint
CREATE INDEX `momento_tipo` ON `momento` (`tipo`);