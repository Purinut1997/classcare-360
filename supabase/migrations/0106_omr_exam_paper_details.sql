-- The existing exam bank policies also govern the printable details.
alter table public.omr_exam_templates
  add column if not exists paper_details jsonb;
