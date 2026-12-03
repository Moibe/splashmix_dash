CREATE TABLE `action_call` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`usuario` text NOT NULL,
	`uid` text NOT NULL,
	`display_name` text,
	`email` text,
	`action_call` integer,
	`trigger_action` text,
	`country_header` text,
	`country_ip` text,
	`creditos` integer,
	`esta_hora` integer,
	`explicit_counter` integer,
	`fecha_registro` text,
	`ga_client` text,
	`open_use` integer,
	`ritmo` real,
	`streak` integer,
	`ultima_generacion_hora` text,
	`ultimo_uso` text,
	`usos` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `action_call_usuario_unique` ON `action_call` (`usuario`);--> statement-breakpoint
CREATE TABLE `creacion` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uid` text NOT NULL,
	`display_name` text,
	`pais` text,
	`correo` text,
	`usos` integer,
	`ritmo` real,
	`prompt` text,
	`prompt_type` text,
	`prompt_eval` text,
	`estilo` text,
	`estilo_agregado` text,
	`calificacion` integer,
	`proveedor` text,
	`seed` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `creacion_uid` ON `creacion` (`uid`);--> statement-breakpoint
CREATE INDEX `creacion_created_at` ON `creacion` (`created_at`);--> statement-breakpoint
CREATE TABLE `funel_compra` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uid` text NOT NULL,
	`usuario` text NOT NULL,
	`mail` text,
	`accion` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `funel_uid` ON `funel_compra` (`uid`);--> statement-breakpoint
CREATE INDEX `funel_accion` ON `funel_compra` (`accion`);