CREATE TABLE `auth_credentials` (
	`id` integer PRIMARY KEY NOT NULL,
	`password_hash` text NOT NULL,
	CONSTRAINT "auth_credentials_single_row_check" CHECK("auth_credentials"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `auth_login_attempts` (
	`client_key` text PRIMARY KEY NOT NULL,
	`failures` integer NOT NULL,
	`reset_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `auth_login_attempts_reset_at_idx` ON `auth_login_attempts` (`reset_at`);--> statement-breakpoint
CREATE TABLE `auth_sessions` (
	`session_key` text PRIMARY KEY NOT NULL,
	`profile_id` text,
	`profile_selection_key` text,
	`created_at` integer NOT NULL,
	`active_at` integer NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `auth_sessions_profile_idx` ON `auth_sessions` (`profile_id`);--> statement-breakpoint
CREATE INDEX `auth_sessions_created_at_idx` ON `auth_sessions` (`created_at`);--> statement-breakpoint
CREATE INDEX `auth_sessions_active_at_idx` ON `auth_sessions` (`active_at`);--> statement-breakpoint
CREATE TABLE `authors` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `authors_normalized_name_unique` ON `authors` (`normalized_name`);--> statement-breakpoint
CREATE TABLE `chapters` (
	`id` text PRIMARY KEY NOT NULL,
	`video_id` text NOT NULL,
	`title` text NOT NULL,
	`start_seconds` integer NOT NULL,
	`sort_order` integer NOT NULL,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `chapters_video_sort_idx` ON `chapters` (`video_id`,`sort_order`);--> statement-breakpoint
CREATE UNIQUE INDEX `chapters_video_start_unique` ON `chapters` (`video_id`,`start_seconds`);--> statement-breakpoint
CREATE TABLE `conversions` (
	`video_id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`progress` real DEFAULT 0 NOT NULL,
	`error` text,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "conversions_status_check" CHECK("conversions"."status" IN ('queued', 'converting', 'ready', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `conversions_status_idx` ON `conversions` (`status`);--> statement-breakpoint
CREATE TABLE `playlist_authors` (
	`playlist_id` text NOT NULL,
	`author_id` text NOT NULL,
	`sort_order` integer NOT NULL,
	PRIMARY KEY(`playlist_id`, `author_id`),
	FOREIGN KEY (`playlist_id`) REFERENCES `playlists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `authors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `playlist_sections` (
	`id` text PRIMARY KEY NOT NULL,
	`playlist_id` text NOT NULL,
	`path` text NOT NULL,
	`title` text NOT NULL,
	`sort_order` integer NOT NULL,
	FOREIGN KEY (`playlist_id`) REFERENCES `playlists`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `playlist_sections_path_unique` ON `playlist_sections` (`path`);--> statement-breakpoint
CREATE INDEX `playlist_sections_sort_idx` ON `playlist_sections` (`playlist_id`,`sort_order`);--> statement-breakpoint
CREATE UNIQUE INDEX `playlist_sections_id_playlist_unique` ON `playlist_sections` (`id`,`playlist_id`);--> statement-breakpoint
CREATE TABLE `playlists` (
	`id` text PRIMARY KEY NOT NULL,
	`path` text NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`cover_path` text,
	`source_provider` text,
	`source_url` text,
	`sort_order` integer NOT NULL,
	CONSTRAINT "playlists_source_check" CHECK(("playlists"."source_provider" IS NULL) = ("playlists"."source_url" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `playlists_path_unique` ON `playlists` (`path`);--> statement-breakpoint
CREATE TABLE `profile_settings` (
	`profile_id` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`profile_id`, `key`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `profile_unlock_attempts` (
	`profile_id` text NOT NULL,
	`client_key` text NOT NULL,
	`failures` integer NOT NULL,
	`reset_at` integer NOT NULL,
	PRIMARY KEY(`profile_id`, `client_key`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `profile_unlock_attempts_reset_idx` ON `profile_unlock_attempts` (`reset_at`);--> statement-breakpoint
CREATE TABLE `profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`role` text DEFAULT 'member' NOT NULL,
	`password_hash` text,
	`sort_order` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "profiles_role_check" CHECK("profiles"."role" IN ('admin', 'member')),
	CONSTRAINT "profiles_admin_password_check" CHECK("profiles"."role" != 'admin' OR "profiles"."password_hash" IS NOT NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profiles_single_admin` ON `profiles` (`role`) WHERE "profiles"."role" = 'admin';--> statement-breakpoint
CREATE TABLE `progress` (
	`profile_id` text NOT NULL,
	`video_id` text NOT NULL,
	`position_seconds` real DEFAULT 0 NOT NULL,
	`completed` integer DEFAULT false NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`profile_id`, `video_id`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `progress_updated_idx` ON `progress` (`profile_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `video_authors` (
	`video_id` text NOT NULL,
	`author_id` text NOT NULL,
	`sort_order` integer NOT NULL,
	PRIMARY KEY(`video_id`, `author_id`),
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `authors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `videos` (
	`id` text PRIMARY KEY NOT NULL,
	`path` text NOT NULL,
	`playlist_id` text,
	`playlist_section_id` text,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`source_provider` text,
	`source_url` text,
	`sort_order` integer NOT NULL,
	`duration_seconds` real NOT NULL,
	`size_bytes` integer NOT NULL,
	`container` text NOT NULL,
	`video_codec` text NOT NULL,
	`audio_codec` text,
	`browser_compatible` integer DEFAULT false NOT NULL,
	`modified_at` text NOT NULL,
	FOREIGN KEY (`playlist_id`) REFERENCES `playlists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`playlist_section_id`,`playlist_id`) REFERENCES `playlist_sections`(`id`,`playlist_id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "videos_section_playlist_check" CHECK("videos"."playlist_section_id" IS NULL OR "videos"."playlist_id" IS NOT NULL),
	CONSTRAINT "videos_source_check" CHECK(("videos"."source_provider" IS NULL) = ("videos"."source_url" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `videos_path_unique` ON `videos` (`path`);--> statement-breakpoint
CREATE INDEX `videos_playlist_sort_idx` ON `videos` (`playlist_id`,`sort_order`);