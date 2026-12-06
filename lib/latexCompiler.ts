import { execFile, spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (
  buffer: Buffer
) => Promise<{ text: string; numpages?: number }>;

export interface CompileResult {
  ok: boolean;
  pageCount: number;
  pdfPath?: string;
  error?: string;
}

function resolveLocalTexBinaries(): { pdflatex: string; tlmgr: string | null } {
  const localDir = path.resolve(process.cwd(), 'TinyTeX', 'bin', 'windows');
  const localPdflatex = path.join(localDir, 'pdflatex.exe');
  const localTlmgr = path.join(localDir, 'tlmgr.bat');

  if (fsSync.existsSync(localPdflatex)) {
    return {
      pdflatex: localPdflatex,
      tlmgr: fsSync.existsSync(localTlmgr) ? localTlmgr : null,
    };
  }
  return { pdflatex: 'pdflatex', tlmgr: null };
}

function extractMissingFiles(logText: string): string[] {
  const missing = new Set<string>();
  const styRegex = /File `([^']+\.(?:sty|cls|def|clo|fd|tex))' not found/g;
  let m: RegExpExecArray | null;
  while ((m = styRegex.exec(logText)) !== null) {
    missing.add(m[1]);
  }
  const inputRegex = /! I can't find file `([^']+)'/g;
  while ((m = inputRegex.exec(logText)) !== null) {
    missing.add(m[1]);
  }
  return Array.from(missing);
}

async function installMissingPackages(tlmgrPath: string, files: string[]): Promise<boolean> {
  const kpsewhich = path.join(path.dirname(tlmgrPath), 'kpsewhich.exe');
  let installedAny = false;

  for (const file of files) {
    const baseName = file.replace(/\.(?:sty|cls|def|clo|fd|tex)$/i, '');
    try {
      await execFileAsync(tlmgrPath, ['install', baseName], {
        timeout: 90000,
        shell: true,
      });
    } catch {
      // ignore and fall through to kpsewhich check
    }

    let found = false;
    try {
      const { stdout } = await execFileAsync(kpsewhich, [file], { timeout: 10000 });
      found = Boolean(stdout.trim());
    } catch {
      found = false;
    }

    if (!found) {
      try {
        const { stdout } = await execFileAsync(
          tlmgrPath,
          ['search', '--global', '--file', `/${file}`],
          { timeout: 30000, shell: true }
        );
        const pkgLine = stdout
          .split(/\r?\n/)
          .find((l) => l.endsWith(':') && !l.startsWith('tlmgr'));
        if (pkgLine) {
          const pkg = pkgLine.replace(/:$/, '').trim();
          await execFileAsync(tlmgrPath, ['install', pkg], {
            timeout: 90000,
            shell: true,
          });
          found = true;
        }
      } catch {
        // Ignore if not found
      }
    }

    if (found) installedAny = true;
  }
  return installedAny;
}

/**
 * Spawns pdflatex with stdin closed ('ignore') so it can NEVER hang waiting for user input.
 */
function runPdflatexDetachedStdin(
  pdflatexBin: string,
  args: string[],
  timeoutMs = 25000
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(pdflatexBin, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderr = '';
    child.stderr?.on('data', (d: Buffer) => {
      stderr += d.toString();
    });

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`pdflatex timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(stderr || `pdflatex exited with code ${code}`));
      }
    });
  });
}

async function compileWithLocalPdflatex(texContent: string): Promise<Buffer> {
  const { pdflatex, tlmgr } = resolveLocalTexBinaries();
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jobhunt-tex-'));
  const texFile = path.join(tmpDir, 'resume.tex');
  const pdfFile = path.join(tmpDir, 'resume.pdf');
  const logFile = path.join(tmpDir, 'resume.log');

  try {
    await fs.writeFile(texFile, texContent, 'utf8');

    const runPdflatex = () =>
      runPdflatexDetachedStdin(
        pdflatex,
        ['-interaction=nonstopmode', '-output-directory', tmpDir, texFile],
        25000
      );

    for (let attempt = 0; attempt < 12; attempt++) {
      try {
        await runPdflatex();
        return await fs.readFile(pdfFile);
      } catch (err) {
        const logContent = await fs.readFile(logFile, 'utf8').catch(() => '');
        const missing = extractMissingFiles(logContent);
        if (tlmgr && missing.length > 0 && attempt < 11) {
          const installed = await installMissingPackages(tlmgr, missing);
          if (installed) continue;
        }
        const hasPdf = await fs
          .access(pdfFile)
          .then(() => true)
          .catch(() => false);
        if (hasPdf && missing.length === 0) {
          return await fs.readFile(pdfFile);
        }
        const snippet = logContent
          .split(/\r?\n/)
          .filter((l) => l.startsWith('!') || l.includes('Error'))
          .slice(0, 6)
          .join(' | ');
        throw new Error(
          `Local pdflatex error: ${snippet || (err instanceof Error ? err.message : String(err))}`
        );
      }
    }

    return await fs.readFile(pdfFile);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function compileWithTexliveNet(texContent: string): Promise<Buffer> {
  const fd = new FormData();
  fd.append('filecontents[]', texContent);
  fd.append('filename[]', 'document.tex');
  fd.append('engine', 'pdflatex');
  fd.append('return', 'pdf');

  const res = await fetch('https://texlive.net/cgi-bin/latexcgi', {
    method: 'POST',
    body: fd,
    signal: AbortSignal.timeout(25000),
  });

  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok || buf.subarray(0, 5).toString() !== '%PDF-') {
    const snippet = buf.toString('utf8').slice(0, 300);
    throw new Error(`texlive.net compile failed (${res.status}): ${snippet}`);
  }
  return buf;
}

export async function compileLatexBuffer(
  texContent: string
): Promise<{ pdfBuffer: Buffer; pageCount: number }> {
  let pdfBuffer: Buffer;
  try {
    pdfBuffer = await compileWithLocalPdflatex(texContent);
  } catch (localErr) {
    if (process.platform === 'win32') {
      throw localErr;
    }
    // Cloud/Linux fallback if container pdflatex lacks a package or times out
    try {
      pdfBuffer = await compileWithTexliveNet(texContent);
    } catch {
      throw localErr;
    }
  }

  const parsed = await pdfParse(pdfBuffer);
  const pageCount = parsed.numpages || 1;
  return { pdfBuffer, pageCount };
}

/**
 * Compiles LaTeX source to PDF using local pdflatex (with Linux cloud fallback),
 * and enforces a strict 1-page maximum.
 */
export async function compileLatexToOnePagePdf(
  texContent: string,
  outputPdfPath: string
): Promise<CompileResult> {
  if (!texContent.trim()) {
    return { ok: false, pageCount: 0, error: 'LaTeX content cannot be empty.' };
  }

  const { pdfBuffer, pageCount } = await compileLatexBuffer(texContent);

  if (pageCount > 1) {
    return {
      ok: false,
      pageCount,
      error: `PAGE_LIMIT_EXCEEDED: Compiled resume is ${pageCount} pages. It must NEVER exceed 1 page. Please shorten bullets, summary, or spacing and re-compile.`,
    };
  }

  await fs.mkdir(path.dirname(outputPdfPath), { recursive: true });
  await fs.writeFile(outputPdfPath, pdfBuffer);

  return {
    ok: true,
    pageCount,
    pdfPath: outputPdfPath,
  };
}
