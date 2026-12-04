CREATE TABLE `uso_token` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`proveedor` text NOT NULL,
	`tarea` text NOT NULL,
	`resultado` text NOT NULL,
	`uid` text,
	`segundos` real,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `uso_token_proveedor` ON `uso_token` (`proveedor`);--> statement-breakpoint
CREATE INDEX `uso_token_created_at` ON `uso_token` (`created_at`);--> statement-breakpoint
-- Arranque: lo ya anotado en `creacion` cuenta como uso (ahí no hay FaceID ni intentos sin cuota).
INSERT INTO `uso_token` (`proveedor`, `tarea`, `resultado`, `uid`, `created_at`)
SELECT lower(`proveedor`), 'generar', CASE WHEN `prompt` LIKE 'error:%' THEN 'error' ELSE 'ok' END, `uid`, `created_at`
FROM `creacion` WHERE `proveedor` IS NOT NULL AND `proveedor` <> '';
