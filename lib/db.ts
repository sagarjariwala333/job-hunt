import mongoose, { Schema, type Model } from 'mongoose';

const globalForMongo = globalThis as unknown as {
  __mongooseConn?: Promise<typeof mongoose>;
};

export async function connectDb(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    throw new Error(
      'MONGODB_URI environment variable is required. Set it to your MongoDB Atlas connection string.'
    );
  }
  if (!globalForMongo.__mongooseConn) {
    globalForMongo.__mongooseConn = mongoose.connect(uri, {
      bufferCommands: false,
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 10_000,
    });
  }
  try {
    return await globalForMongo.__mongooseConn;
  } catch (err) {
    globalForMongo.__mongooseConn = undefined;
    throw err;
  }
}

export function nowUtcStr(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export function toBuffer(val: unknown): Buffer | null {
  if (!val) return null;
  if (Buffer.isBuffer(val)) return val;
  if (val instanceof Uint8Array) return Buffer.from(val);
  if (typeof val === 'object' && val !== null && 'buffer' in val) {
    const inner = (val as { buffer: unknown }).buffer;
    if (Buffer.isBuffer(inner) || inner instanceof Uint8Array) {
      return Buffer.from(inner);
    }
  }
  return null;
}

export interface JobLink {
  label: string;
  url: string;
}

export interface JobRow {
  id: number;
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  apply_url: string;
  links_json: string;
  description: string;
  chatgpt_summary: string;
  hr_email: string;
  discovered_emails_json: string;
  status: string;
  source: string;
  created_at: string;
  updated_at: string;
}

export interface ResumeRow {
  id: number;
  filename: string;
  stored_path: string;
  mime_type: string;
  extracted_text: string;
  tex_content: string;
  file_data?: Buffer | null;
  is_active: number;
  include_in_context?: number;
  role_label?: string;
  created_at: string;
}

export interface JobResumeRow {
  id: number;
  job_id: number;
  base_resume_id: number | null;
  tex_content: string;
  pdf_path: string;
  pdf_data?: Buffer | null;
  page_count: number;
  change_summary: string;
  updated_by: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface JobResumeVersionRow {
  id: number;
  job_id: number;
  base_resume_id: number | null;
  version: number;
  tex_content: string;
  pdf_path: string;
  pdf_data?: Buffer | null;
  page_count: number;
  visible_chars: number;
  bullet_count: number;
  change_summary: string;
  patches_json: string;
  warnings_json: string;
  created_by: string;
  is_selected: number;
  created_at: string;
}

export interface JobMatchRow {
  id: number;
  job_id: number;
  resume_id: number | null;
  match_percentage: number;
  call_probability: number;
  will_get_call: string;
  summary: string;
  gaps_json: string;
  suggestions_json: string;
  synced_at: string;
}

export interface JobVersionMatchRow {
  id: number;
  job_id: number;
  version: number;
  match_percentage: number;
  call_probability: number;
  will_get_call: string;
  summary: string;
  gaps_json: string;
  suggestions_json: string;
  synced_at: string;
}

export interface CoverLetterRow {
  id: number;
  job_id: number;
  subject_suggestion: string;
  content: string;
  version: number;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface EmailQueueRow {
  id: number;
  job_id: number | null;
  resume_id: number | null;
  to_email: string;
  subject: string;
  body: string;
  attach_resume: number;
  attach_cover_letter: number;
  status: string;
  queued_by: string;
  error_message: string;
  scheduled_at: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

interface CounterDoc {
  _id: string;
  seq: number;
}

interface SettingDoc {
  key: string;
  value: string;
}

const counterSchema = new Schema<CounterDoc>(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { versionKey: false }
);

const jobSchema = new Schema<JobRow>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    title: { type: String, required: true },
    company: { type: String, required: true },
    location: { type: String, default: '' },
    salary: { type: String, default: '' },
    job_type: { type: String, default: '' },
    apply_url: { type: String, default: '' },
    links_json: { type: String, default: '[]' },
    description: { type: String, required: true },
    chatgpt_summary: { type: String, default: '' },
    hr_email: { type: String, default: '' },
    discovered_emails_json: { type: String, default: '[]' },
    status: { type: String, default: 'saved', index: true },
    source: { type: String, default: 'chatgpt' },
    created_at: { type: String, default: nowUtcStr },
    updated_at: { type: String, default: nowUtcStr },
  },
  { versionKey: false }
);

const resumeSchema = new Schema<ResumeRow>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    filename: { type: String, required: true },
    stored_path: { type: String, default: '' },
    mime_type: { type: String, required: true },
    extracted_text: { type: String, required: true },
    tex_content: { type: String, default: '' },
    file_data: { type: Buffer, default: null },
    is_active: { type: Number, default: 1, index: true },
    include_in_context: { type: Number, default: 1 },
    role_label: { type: String, default: '' },
    created_at: { type: String, default: nowUtcStr },
  },
  { versionKey: false }
);

const jobResumeSchema = new Schema<JobResumeRow>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    job_id: { type: Number, required: true, unique: true, index: true },
    base_resume_id: { type: Number, default: null },
    tex_content: { type: String, default: '' },
    pdf_path: { type: String, default: '' },
    pdf_data: { type: Buffer, default: null },
    page_count: { type: Number, default: 0 },
    change_summary: { type: String, default: '' },
    updated_by: { type: String, default: 'chatgpt' },
    version: { type: Number, default: 1 },
    created_at: { type: String, default: nowUtcStr },
    updated_at: { type: String, default: nowUtcStr },
  },
  { versionKey: false }
);

const jobResumeVersionSchema = new Schema<JobResumeVersionRow>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    job_id: { type: Number, required: true, index: true },
    base_resume_id: { type: Number, default: null },
    version: { type: Number, required: true },
    tex_content: { type: String, required: true },
    pdf_path: { type: String, default: '' },
    pdf_data: { type: Buffer, default: null },
    page_count: { type: Number, default: 1 },
    visible_chars: { type: Number, default: 0 },
    bullet_count: { type: Number, default: 0 },
    change_summary: { type: String, default: '' },
    patches_json: { type: String, default: '[]' },
    warnings_json: { type: String, default: '[]' },
    created_by: { type: String, default: 'chatgpt' },
    is_selected: { type: Number, default: 0 },
    created_at: { type: String, default: nowUtcStr },
  },
  { versionKey: false }
);
jobResumeVersionSchema.index({ job_id: 1, version: 1 }, { unique: true });

const jobMatchSchema = new Schema<JobMatchRow>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    job_id: { type: Number, required: true, unique: true, index: true },
    resume_id: { type: Number, default: null },
    match_percentage: { type: Number, required: true },
    call_probability: { type: Number, required: true },
    will_get_call: { type: String, required: true },
    summary: { type: String, required: true },
    gaps_json: { type: String, default: '[]' },
    suggestions_json: { type: String, default: '[]' },
    synced_at: { type: String, default: nowUtcStr },
  },
  { versionKey: false }
);

const jobVersionMatchSchema = new Schema<JobVersionMatchRow>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    job_id: { type: Number, required: true, index: true },
    version: { type: Number, default: 0 },
    match_percentage: { type: Number, required: true },
    call_probability: { type: Number, required: true },
    will_get_call: { type: String, required: true },
    summary: { type: String, required: true },
    gaps_json: { type: String, default: '[]' },
    suggestions_json: { type: String, default: '[]' },
    synced_at: { type: String, default: nowUtcStr },
  },
  { versionKey: false }
);
jobVersionMatchSchema.index({ job_id: 1, version: 1 }, { unique: true });

const coverLetterSchema = new Schema<CoverLetterRow>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    job_id: { type: Number, required: true, unique: true, index: true },
    subject_suggestion: { type: String, default: '' },
    content: { type: String, required: true },
    version: { type: Number, default: 1 },
    updated_by: { type: String, default: 'chatgpt' },
    created_at: { type: String, default: nowUtcStr },
    updated_at: { type: String, default: nowUtcStr },
  },
  { versionKey: false }
);

const emailQueueSchema = new Schema<EmailQueueRow>(
  {
    id: { type: Number, required: true, unique: true, index: true },
    job_id: { type: Number, default: null, index: true },
    resume_id: { type: Number, default: null },
    to_email: { type: String, required: true },
    subject: { type: String, required: true },
    body: { type: String, required: true },
    attach_resume: { type: Number, default: 1 },
    attach_cover_letter: { type: Number, default: 1 },
    status: { type: String, default: 'queued', index: true },
    queued_by: { type: String, default: 'app' },
    error_message: { type: String, default: '' },
    scheduled_at: { type: String, default: null },
    sent_at: { type: String, default: null },
    created_at: { type: String, default: nowUtcStr },
    updated_at: { type: String, default: nowUtcStr },
  },
  { versionKey: false }
);

const settingSchema = new Schema<SettingDoc>(
  {
    key: { type: String, required: true, unique: true, index: true },
    value: { type: String, required: true },
  },
  { versionKey: false }
);

export const CounterModel: Model<CounterDoc> =
  mongoose.models.Counter || mongoose.model<CounterDoc>('Counter', counterSchema);

export const JobModel: Model<JobRow> =
  mongoose.models.Job || mongoose.model<JobRow>('Job', jobSchema);

export const ResumeModel: Model<ResumeRow> =
  mongoose.models.Resume || mongoose.model<ResumeRow>('Resume', resumeSchema);

export const JobResumeModel: Model<JobResumeRow> =
  mongoose.models.JobResume || mongoose.model<JobResumeRow>('JobResume', jobResumeSchema);

export const JobResumeVersionModel: Model<JobResumeVersionRow> =
  mongoose.models.JobResumeVersion ||
  mongoose.model<JobResumeVersionRow>('JobResumeVersion', jobResumeVersionSchema);

export const JobMatchModel: Model<JobMatchRow> =
  mongoose.models.JobMatch || mongoose.model<JobMatchRow>('JobMatch', jobMatchSchema);

export const JobVersionMatchModel: Model<JobVersionMatchRow> =
  mongoose.models.JobVersionMatch ||
  mongoose.model<JobVersionMatchRow>('JobVersionMatch', jobVersionMatchSchema);

export const CoverLetterModel: Model<CoverLetterRow> =
  mongoose.models.CoverLetter ||
  mongoose.model<CoverLetterRow>('CoverLetter', coverLetterSchema);

export const EmailQueueModel: Model<EmailQueueRow> =
  mongoose.models.EmailQueue || mongoose.model<EmailQueueRow>('EmailQueue', emailQueueSchema);

export const SettingModel: Model<SettingDoc> =
  mongoose.models.Setting || mongoose.model<SettingDoc>('Setting', settingSchema);

export async function getNextSeq(name: string): Promise<number> {
  await connectDb();
  const doc = await CounterModel.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', lean: true }
  );
  return doc!.seq;
}

export function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getActiveResume(): Promise<ResumeRow | undefined> {
  await connectDb();
  const row = await ResumeModel.findOne({ is_active: 1 }).sort({ id: -1 }).lean<ResumeRow>();
  if (!row) return undefined;

  if (
    !row.tex_content &&
    (row.extracted_text.includes('\\documentclass') ||
      row.extracted_text.includes('\\begin{document}'))
  ) {
    await ResumeModel.updateOne({ id: row.id }, { $set: { tex_content: row.extracted_text } });
    row.tex_content = row.extracted_text;
  }

  return row;
}

export async function getContextResumes(): Promise<ResumeRow[]> {
  await connectDb();
  const rows = await ResumeModel.find({ include_in_context: { $ne: 0 } })
    .sort({ is_active: -1, id: -1 })
    .select('-file_data')
    .lean<ResumeRow[]>();

  for (const row of rows) {
    if (
      !row.tex_content &&
      (row.extracted_text.includes('\\documentclass') ||
        row.extracted_text.includes('\\begin{document}'))
    ) {
      await ResumeModel.updateOne({ id: row.id }, { $set: { tex_content: row.extracted_text } });
      row.tex_content = row.extracted_text;
    }
  }

  return rows;
}

export async function getSetting(key: string, defaultValue = ''): Promise<string> {
  await connectDb();
  const row = await SettingModel.findOne({ key }).lean<SettingDoc>();
  return row ? row.value : defaultValue;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await connectDb();
  await SettingModel.updateOne({ key }, { $set: { value } }, { upsert: true });
}
