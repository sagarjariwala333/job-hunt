import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import mammoth from 'mammoth';
import { extractTextFromLatex } from './resumeMetrics';

export { extractTextFromLatex };

const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (
  buffer: Buffer
) => Promise<{ text: string; numpages?: number }>;

export interface ParsedResume {
  text: string;
  texContent: string;
}

/**
 * Extracts readable text (and raw LaTeX if .tex) from an uploaded resume file.
 */
export async function extractResumeData(
  filePath: string,
  mimeType: string,
  originalName: string
): Promise<ParsedResume> {
  const ext = path.extname(originalName).toLowerCase();
  const buffer = await fs.readFile(filePath);

  if (ext === '.tex') {
    const texContent = buffer.toString('utf8').trim();
    const text = extractTextFromLatex(texContent) || texContent;
    return { text, texContent };
  }

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    const data = await pdfParse(buffer);
    return { text: (data.text || '').trim(), texContent: '' };
  }

  if (
    ext === '.docx' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const result = await mammoth.extractRawText({ buffer });
    return { text: (result.value || '').trim(), texContent: '' };
  }

  if (ext === '.txt' || ext === '.md' || mimeType.startsWith('text/')) {
    const raw = buffer.toString('utf8').trim();
    const looksLikeLatex =
      raw.includes('\\documentclass') || raw.includes('\\begin{document}');
    if (looksLikeLatex) {
      return { text: extractTextFromLatex(raw) || raw, texContent: raw };
    }
    return { text: raw, texContent: '' };
  }

  throw new Error(
    `Unsupported resume format (${ext || mimeType}). Please upload TEX, PDF, DOCX, or TXT.`
  );
}
