-- Expand-only migration for Google Drive Auto-Replace (Upload-Then-Delete) & Duplicate Cleanup
-- Compliant with .agents/rules/safe-system-updates.md (zero downtime, nullable/defaulted columns, RLS safe).

alter table public.workspace_drive_connections
  add column if not exists auto_replace_old_files boolean not null default true;

alter table public.app_files
  add column if not exists replace_key text;

create index if not exists app_files_workspace_replace_key_idx
  on public.app_files (workspace_id, folder_category, replace_key, created_at desc)
  where deleted_at is null and replace_key is not null;

notify pgrst, 'reload schema';
