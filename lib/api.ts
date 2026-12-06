import type {
  JobDetail,
  JobSummary,
  QueuedEmail,
  ResumeItem,
  ResumeVersion,
  SmtpSettings,
  TailoredResume,
} from './types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: options?.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (data as { error?: string; message?: string }).error ||
        (data as { message?: string }).message ||
        `HTTP ${res.status}`
    );
  }
  return data as T;
}

export const api = {
  listJobs: (status = 'all', search = '') => {
    const params = new URLSearchParams();
    if (status && status !== 'all') params.set('status', status);
    if (search.trim()) params.set('search', search.trim());
    const qs = params.toString();
    return request<JobSummary[]>(`/api/jobs${qs ? `?${qs}` : ''}`);
  },
  getJob: (id: number) => request<JobDetail>(`/api/jobs/${id}`),
  createJob: (payload: {
    title: string;
    company: string;
    description: string;
    chatgpt_summary?: string;
    apply_url?: string;
    location?: string;
    salary?: string;
    job_type?: string;
  }) => request<JobSummary>('/api/jobs', { method: 'POST', body: JSON.stringify(payload) }),
  updateJob: (id: number, payload: Record<string, unknown>) =>
    request<JobSummary>(`/api/jobs/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteJob: (id: number) => request<{ ok: boolean }>(`/api/jobs/${id}`, { method: 'DELETE' }),
  saveCoverLetter: (jobId: number, content: string, subject_suggestion = '') =>
    request(`/api/jobs/${jobId}/cover-letter`, {
      method: 'PUT',
      body: JSON.stringify({ content, subject_suggestion }),
    }),
  saveTailoredResume: (
    jobId: number,
    tex_content: string,
    change_summary = '',
    allow_major_edits = false
  ) =>
    request<ResumeVersion & { warnings?: string[] }>(`/api/jobs/${jobId}/resume`, {
      method: 'PUT',
      body: JSON.stringify({ tex_content, change_summary, allow_major_edits }),
    }),
  selectResumeVersion: (jobId: number, version: number) =>
    request<ResumeVersion>(`/api/jobs/${jobId}/resume`, {
      method: 'POST',
      body: JSON.stringify({ action: 'select', version }),
    }),
  deleteResumeVersion: (jobId: number, version: number) =>
    request<{ ok: boolean; nextSelectedVersion: number | null }>(
      `/api/jobs/${jobId}/resume?version=${version}`,
      { method: 'DELETE' }
    ),

  listResumes: () => request<ResumeItem[]>('/api/resumes'),
  uploadResume: (file: File) => {
    const fd = new FormData();
    fd.append('resume', file);
    return request<ResumeItem>('/api/resumes', { method: 'POST', body: fd });
  },
  activateResume: (id: number) =>
    request<ResumeItem>(`/api/resumes/${id}/activate`, { method: 'POST' }),
  updateResumeTex: (id: number, tex_content: string) =>
    request<ResumeItem>(`/api/resumes/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ tex_content }),
    }),
  updateResumeMeta: (id: number, payload: { include_in_context?: boolean; role_label?: string }) =>
    request<ResumeItem>(`/api/resumes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteResume: (id: number) => request<{ ok: boolean }>(`/api/resumes/${id}`, { method: 'DELETE' }),

  listEmails: () => request<QueuedEmail[]>('/api/emails'),
  queueEmail: (payload: {
    job_id?: number | null;
    to_email: string;
    subject: string;
    body: string;
    attach_resume: boolean;
    attach_cover_letter: boolean;
    scheduled_at?: string | null;
  }) => request<QueuedEmail>('/api/emails', { method: 'POST', body: JSON.stringify(payload) }),
  updateEmail: (id: number, payload: Partial<QueuedEmail>) =>
    request<QueuedEmail>(`/api/emails/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  sendEmail: (id: number) => request<QueuedEmail>(`/api/emails/${id}/send`, { method: 'POST' }),
  sendAllEmails: () =>
    request<{ total: number; results: Array<{ id: number; ok: boolean; error?: string }> }>(
      '/api/emails/send-all',
      { method: 'POST' }
    ),
  deleteEmail: (id: number) => request<{ ok: boolean }>(`/api/emails/${id}`, { method: 'DELETE' }),

  getSmtpSettings: () => request<SmtpSettings>('/api/settings/smtp'),
  saveSmtpSettings: (payload: Partial<SmtpSettings>) =>
    request<SmtpSettings>('/api/settings/smtp', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  verifySmtp: () =>
    request<{ ok: boolean; message: string }>('/api/settings/smtp/verify', { method: 'POST' }),
};
