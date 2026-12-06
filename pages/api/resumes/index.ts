import fs from 'node:fs';
import os from 'node:os';
import type { NextApiRequest, NextApiResponse } from 'next';
import formidable from 'formidable';
import {
  connectDb,
  getNextSeq,
  nowUtcStr,
  ResumeModel,
  type ResumeRow,
} from '@/lib/db';
import { extractResumeData } from '@/lib/resumeParser';
import { uploadStoredFile } from '@/lib/storage';

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  await connectDb();

  if (req.method === 'GET') {
    const rows = await ResumeModel.find({})
      .sort({ id: -1 })
      .select('-file_data')
      .lean<ResumeRow[]>();
    res.status(200).json(rows);
    return;
  }

  if (req.method === 'POST') {
    const form = formidable({
      uploadDir: os.tmpdir(),
      keepExtensions: true,
      maxFileSize: 10 * 1024 * 1024,
      filename: (_name, _ext, part) => {
        const safeName = (part.originalFilename || 'resume').replace(/[^a-zA-Z0-9._-]+/g, '_');
        return `${Date.now()}_${safeName}`;
      },
    });

    try {
      const [, files] = await form.parse(req);
      const uploaded = Array.isArray(files.resume) ? files.resume[0] : files.resume;
      if (!uploaded) {
        res.status(400).json({ error: 'No resume file uploaded' });
        return;
      }

      const originalName = uploaded.originalFilename || 'resume.txt';
      const mimeType = uploaded.mimetype || 'application/octet-stream';

      try {
        const parsed = await extractResumeData(uploaded.filepath, mimeType, originalName);
        if (!parsed.text) {
          throw new Error('Could not extract any readable text from this file.');
        }

        const fileBuffer = fs.readFileSync(uploaded.filepath);
        const safeName = originalName.replace(/[^a-zA-Z0-9._-]+/g, '_');
        const storedPath = await uploadStoredFile(
          `resumes/${Date.now()}_${safeName}`,
          fileBuffer,
          mimeType
        );

        await ResumeModel.updateMany({}, { $set: { is_active: 0 } });
        const id = await getNextSeq('resumes');
        const createdDoc = await ResumeModel.create({
          id,
          filename: originalName,
          stored_path: storedPath,
          mime_type: mimeType,
          extracted_text: parsed.text,
          tex_content: parsed.texContent,
          file_data: null,
          is_active: 1,
          include_in_context: 1,
          created_at: nowUtcStr(),
        });

        const { file_data: _omit, ...created } = createdDoc.toObject() as ResumeRow;
        res.status(201).json(created);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to parse resume',
        });
      } finally {
        if (fs.existsSync(uploaded.filepath)) {
          fs.unlinkSync(uploaded.filepath);
        }
      }
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Upload failed',
      });
    }
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}
