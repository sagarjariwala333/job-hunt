import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import mongoose from 'mongoose';
import { createClient } from '@supabase/supabase-js';

const SQLITE_PATH = path.resolve(process.cwd(), 'data', 'job_hunt.sqlite');

function readFileBufferOrNull(filePath) {
  if (!filePath) return null;
  try {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath);
    }
  } catch {
    // ignore missing or unreadable file
  }
  return null;
}

async function createSupabaseUploader() {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'job-hunt-files').trim() || 'job-hunt-files';

  if (!url || !key) {
    return null;
  }

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error } = await supabase.storage.getBucket(bucket);
  if (error) {
    const { error: createErr } = await supabase.storage.createBucket(bucket, { public: false });
    if (createErr && !createErr.message.toLowerCase().includes('already exists')) {
      throw new Error(`Failed to create Supabase bucket "${bucket}": ${createErr.message}`);
    }
  }

  return async (objectKey, buffer, contentType) => {
    const cleanKey = objectKey.replace(/^\/+/, '');
    const { error: upErr } = await supabase.storage.from(bucket).upload(cleanKey, buffer, {
      contentType,
      upsert: true,
    });
    if (upErr) {
      throw new Error(`Supabase upload failed for ${cleanKey}: ${upErr.message}`);
    }
    return `sb://${cleanKey}`;
  };
}

async function main() {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    console.error(
      'ERROR: MONGODB_URI is not set. Add MONGODB_URI=mongodb+srv://... to your .env file and re-run.'
    );
    process.exit(1);
  }

  if (!fs.existsSync(SQLITE_PATH)) {
    console.error(`ERROR: Local SQLite file not found at ${SQLITE_PATH}`);
    process.exit(1);
  }

  const uploadToSupabase = await createSupabaseUploader();
  if (uploadToSupabase) {
    console.log('Supabase Storage enabled: uploading binary files to Supabase bucket...');
  } else {
    console.log(
      'WARN: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set. Storing binary buffers in MongoDB.'
    );
  }

  const sqlite = new DatabaseSync(SQLITE_PATH);
  await mongoose.connect(uri);
  const db = mongoose.connection.db;

  try {
    // 1. jobs
    const jobs = sqlite.prepare('SELECT * FROM jobs ORDER BY id ASC').all();
    for (const j of jobs) {
      await db.collection('jobs').updateOne(
        { id: j.id },
        {
          $set: {
            id: j.id,
            title: j.title,
            company: j.company,
            location: j.location || '',
            salary: j.salary || '',
            job_type: j.job_type || '',
            apply_url: j.apply_url || '',
            links_json: j.links_json || '[]',
            description: j.description,
            chatgpt_summary: j.chatgpt_summary || '',
            hr_email: j.hr_email || '',
            discovered_emails_json: j.discovered_emails_json || '[]',
            status: j.status,
            source: j.source,
            created_at: j.created_at,
            updated_at: j.updated_at,
          },
        },
        { upsert: true }
      );
    }
    console.log(`Synced jobs: ${jobs.length}`);

    // 2. resumes
    const resumes = sqlite.prepare('SELECT * FROM resumes ORDER BY id ASC').all();
    for (const r of resumes) {
      const fileData = readFileBufferOrNull(r.stored_path);
      let storedPath = r.stored_path || '';
      let mongoFileData = fileData;

      if (uploadToSupabase && fileData) {
        const safeName = r.filename.replace(/[^a-zA-Z0-9._-]+/g, '_');
        storedPath = await uploadToSupabase(
          `resumes/${r.id}_${safeName}`,
          fileData,
          r.mime_type || 'application/octet-stream'
        );
        mongoFileData = null;
      }

      await db.collection('resumes').updateOne(
        { id: r.id },
        {
          $set: {
            id: r.id,
            filename: r.filename,
            stored_path: storedPath,
            mime_type: r.mime_type,
            extracted_text: r.extracted_text,
            tex_content: r.tex_content || '',
            file_data: mongoFileData,
            is_active: r.is_active,
            created_at: r.created_at,
          },
        },
        { upsert: true }
      );
    }
    console.log(`Synced resumes: ${resumes.length}`);

    // 3. job_resumes
    const jobResumes = sqlite.prepare('SELECT * FROM job_resumes ORDER BY id ASC').all();
    for (const jr of jobResumes) {
      const pdfData = readFileBufferOrNull(jr.pdf_path);
      let pdfPath = jr.pdf_path || '';
      let mongoPdfData = pdfData;

      if (uploadToSupabase && pdfData) {
        pdfPath = await uploadToSupabase(
          `tailored/job_${jr.job_id}_v${jr.version}.pdf`,
          pdfData,
          'application/pdf'
        );
        mongoPdfData = null;
      }

      await db.collection('jobresumes').updateOne(
        { job_id: jr.job_id },
        {
          $set: {
            id: jr.id,
            job_id: jr.job_id,
            base_resume_id: jr.base_resume_id,
            tex_content: jr.tex_content,
            pdf_path: pdfPath,
            pdf_data: mongoPdfData,
            page_count: jr.page_count,
            change_summary: jr.change_summary,
            updated_by: jr.updated_by,
            version: jr.version,
            created_at: jr.created_at,
            updated_at: jr.updated_at,
          },
        },
        { upsert: true }
      );
    }
    console.log(`Synced job_resumes: ${jobResumes.length}`);

    // 4. job_resume_versions
    const versions = sqlite.prepare('SELECT * FROM job_resume_versions ORDER BY id ASC').all();
    for (const v of versions) {
      const pdfData = readFileBufferOrNull(v.pdf_path);
      let pdfPath = v.pdf_path || '';
      let mongoPdfData = pdfData;

      if (uploadToSupabase && pdfData) {
        pdfPath = await uploadToSupabase(
          `tailored/job_${v.job_id}_v${v.version}.pdf`,
          pdfData,
          'application/pdf'
        );
        mongoPdfData = null;
      }

      await db.collection('jobresumeversions').updateOne(
        { job_id: v.job_id, version: v.version },
        {
          $set: {
            id: v.id,
            job_id: v.job_id,
            base_resume_id: v.base_resume_id,
            version: v.version,
            tex_content: v.tex_content,
            pdf_path: pdfPath,
            pdf_data: mongoPdfData,
            page_count: v.page_count,
            visible_chars: v.visible_chars,
            bullet_count: v.bullet_count,
            change_summary: v.change_summary,
            patches_json: v.patches_json,
            warnings_json: v.warnings_json,
            created_by: v.created_by,
            is_selected: v.is_selected,
            created_at: v.created_at,
          },
        },
        { upsert: true }
      );
    }
    console.log(`Synced job_resume_versions: ${versions.length}`);

    // 5. job_matches
    const matches = sqlite.prepare('SELECT * FROM job_matches ORDER BY id ASC').all();
    for (const m of matches) {
      await db.collection('jobmatches').updateOne(
        { job_id: m.job_id },
        {
          $set: {
            id: m.id,
            job_id: m.job_id,
            resume_id: m.resume_id,
            match_percentage: m.match_percentage,
            call_probability: m.call_probability,
            will_get_call: m.will_get_call,
            summary: m.summary,
            gaps_json: m.gaps_json,
            suggestions_json: m.suggestions_json,
            synced_at: m.synced_at,
          },
        },
        { upsert: true }
      );
    }
    console.log(`Synced job_matches: ${matches.length}`);

    // 6. job_version_matches
    const vMatches = sqlite.prepare('SELECT * FROM job_version_matches ORDER BY id ASC').all();
    for (const vm of vMatches) {
      await db.collection('jobversionmatches').updateOne(
        { job_id: vm.job_id, version: vm.version },
        {
          $set: {
            id: vm.id,
            job_id: vm.job_id,
            version: vm.version,
            match_percentage: vm.match_percentage,
            call_probability: vm.call_probability,
            will_get_call: vm.will_get_call,
            summary: vm.summary,
            gaps_json: vm.gaps_json,
            suggestions_json: vm.suggestions_json,
            synced_at: vm.synced_at,
          },
        },
        { upsert: true }
      );
    }
    console.log(`Synced job_version_matches: ${vMatches.length}`);

    // 7. cover_letters
    const coverLetters = sqlite.prepare('SELECT * FROM cover_letters ORDER BY id ASC').all();
    for (const cl of coverLetters) {
      await db.collection('coverletters').updateOne(
        { job_id: cl.job_id },
        {
          $set: {
            id: cl.id,
            job_id: cl.job_id,
            subject_suggestion: cl.subject_suggestion,
            content: cl.content,
            version: cl.version,
            updated_by: cl.updated_by,
            created_at: cl.created_at,
            updated_at: cl.updated_at,
          },
        },
        { upsert: true }
      );
    }
    console.log(`Synced cover_letters: ${coverLetters.length}`);

    // 8. email_queue
    const emails = sqlite.prepare('SELECT * FROM email_queue ORDER BY id ASC').all();
    for (const e of emails) {
      await db.collection('emailqueues').updateOne(
        { id: e.id },
        {
          $set: {
            id: e.id,
            job_id: e.job_id,
            resume_id: e.resume_id,
            to_email: e.to_email,
            subject: e.subject,
            body: e.body,
            attach_resume: e.attach_resume,
            attach_cover_letter: e.attach_cover_letter,
            status: e.status,
            queued_by: e.queued_by,
            error_message: e.error_message,
            scheduled_at: e.scheduled_at,
            sent_at: e.sent_at,
            created_at: e.created_at,
            updated_at: e.updated_at,
          },
        },
        { upsert: true }
      );
    }
    console.log(`Synced email_queue: ${emails.length}`);

    // 9. settings
    const settings = sqlite.prepare('SELECT * FROM settings').all();
    for (const s of settings) {
      await db.collection('settings').updateOne(
        { key: s.key },
        { $set: { key: s.key, value: s.value } },
        { upsert: true }
      );
    }
    console.log(`Synced settings: ${settings.length}`);

    // Sync auto-increment counters
    const counterMap = [
      ['jobs', jobs],
      ['resumes', resumes],
      ['job_resumes', jobResumes],
      ['job_resume_versions', versions],
      ['job_matches', matches],
      ['job_version_matches', vMatches],
      ['cover_letters', coverLetters],
      ['email_queue', emails],
    ];
    for (const [name, rows] of counterMap) {
      const maxId = rows.reduce((max, r) => Math.max(max, Number(r.id) || 0), 0);
      await db.collection('counters').updateOne(
        { _id: name },
        { $max: { seq: maxId } },
        { upsert: true }
      );
    }

    console.log('Migration complete!');
  } finally {
    sqlite.close();
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
