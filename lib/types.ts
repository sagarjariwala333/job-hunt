export interface JobLink {
  label: string;
  url: string;
}

export interface JobMatch {
  id: number;
  job_id: number;
  resume_id: number | null;
  match_percentage: number;
  call_probability: number;
  will_get_call: string;
  summary: string;
  gaps: string[];
  suggestions: string[];
  synced_at: string;
}

export interface CoverLetter {
  id: number;
  job_id: number;
  subject_suggestion: string;
  content: string;
  version: number;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface TailoredResume {
  id: number;
  job_id: number;
  base_resume_id: number | null;
  tex_content: string;
  pdf_path: string;
  page_count: number;
  change_summary: string;
  updated_by: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface DiscoveredEmail {
  email: string;
  category: 'hr_career' | 'fallback';
  source: string;
}

export interface JobSummary {
  id: number;
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  apply_url: string;
  links: JobLink[];
  description: string;
  chatgpt_summary: string;
  hr_email?: string;
  status: string;
  source: string;
  created_at: string;
  updated_at: string;
  match_percentage: number | null;
  call_probability: number | null;
  will_get_call: string | null;
  has_cover_letter: number;
  has_tailored_resume?: number;
}

export interface ResumeVersion {
  id: number;
  job_id: number;
  base_resume_id: number | null;
  version: number;
  tex_content: string;
  pdf_path: string;
  page_count: number;
  visible_chars: number;
  bullet_count: number;
  change_summary: string;
  patches: Array<{ find: string; replace: string; reason?: string }>;
  warnings: string[];
  created_by: 'original' | 'chatgpt' | 'user';
  is_selected: number;
  created_at: string;
  match?: JobMatch | null;
}

export interface JobDetail extends JobSummary {
  discovered_emails?: DiscoveredEmail[];
  match: JobMatch | null;
  cover_letter: CoverLetter | null;
  tailored_resume: TailoredResume | null;
  resume_versions?: ResumeVersion[];
}

export interface ResumeItem {
  id: number;
  filename: string;
  stored_path: string;
  mime_type: string;
  extracted_text: string;
  tex_content: string;
  is_active: number;
  include_in_context?: number;
  role_label?: string;
  created_at: string;
}

export interface QueuedEmail {
  id: number;
  job_id: number | null;
  resume_id: number | null;
  job_title: string | null;
  job_company: string | null;
  resume_filename: string | null;
  to_email: string;
  subject: string;
  body: string;
  attach_resume: number;
  attach_cover_letter: number;
  status: 'queued' | 'scheduled' | 'sent' | 'failed' | 'draft';
  queued_by: 'app' | 'chatgpt';
  error_message: string;
  scheduled_at: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  hasPass: boolean;
  fromName: string;
  fromEmail: string;
  dryRun: boolean;
}
