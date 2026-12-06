/**
 * Strips LaTeX preamble and commands into readable plain text for matching & metrics.
 */
export function extractTextFromLatex(tex: string): string {
  const bodyMatch = tex.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
  const body = bodyMatch ? bodyMatch[1] : tex;

  return body
    .replace(/%.*$/gm, '')
    .replace(/\\(vspace|hspace|hfill|vfill|newpage|clearpage|small|large|Large|LARGE|huge|Huge|bfseries|itshape|scshape|raggedright|centering|noindent)\b/g, ' ')
    .replace(/\\(?:textbf|textit|emph|underline|href|url|section\*?|subsection\*?|resumeSubheading|resumeProjectHeading|resumeItem)\b(?:\[[^\]]*\])?/g, ' ')
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?/g, ' ')
    .replace(/[{}]/g, ' ')
    .replace(/\\\\/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface LatexPatch {
  find: string;
  replace: string;
  reason?: string;
}

export interface LatexMetrics {
  visibleChars: number;
  bulletCount: number;
  bodyLineCount: number;
}

export interface DeltaAnalysis {
  charDelta: number;
  charDeltaPct: number;
  bulletDelta: number;
  changedLines: number;
  changedLineRatioPct: number;
  warnings: string[];
}

export interface DiffLine {
  type: 'same' | 'added' | 'removed';
  text: string;
}

export function extractBodyLines(tex: string): string[] {
  const m = tex.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
  const body = m ? m[1] : tex;
  return body
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
}

export function computeLatexMetrics(tex: string): LatexMetrics {
  const plain = extractTextFromLatex(tex);
  const bulletMatches = tex.match(/\\(?:resumeItem|item)\b/g) || [];
  const bodyLines = extractBodyLines(tex);
  return {
    visibleChars: plain.length,
    bulletCount: bulletMatches.length,
    bodyLineCount: bodyLines.length,
  };
}

export function analyzeDeltaAgainstBaseline(
  baselineTex: string,
  candidateTex: string,
  allowMajorEdits = false
): DeltaAnalysis {
  const base = computeLatexMetrics(baselineTex);
  const next = computeLatexMetrics(candidateTex);

  const charDelta = next.visibleChars - base.visibleChars;
  const charDeltaPct =
    base.visibleChars > 0 ? Math.round((charDelta / base.visibleChars) * 1000) / 10 : 0;
  const bulletDelta = next.bulletCount - base.bulletCount;

  const baseLines = extractBodyLines(baselineTex);
  const nextLines = extractBodyLines(candidateTex);
  const diff = computeLineDiff(baseLines.join('\n'), nextLines.join('\n'));
  const changedLines = diff.filter((d) => d.type !== 'same').length;
  const denom = Math.max(baseLines.length, nextLines.length, 1);
  const changedLineRatioPct = Math.round((changedLines / denom) * 1000) / 10;

  const warnings: string[] = [];
  if (!allowMajorEdits) {
    if (Math.abs(charDeltaPct) > 5) {
      warnings.push(
        `Soft check: Visible text length changed by ${charDeltaPct > 0 ? '+' : ''}${charDeltaPct}% (${next.visibleChars} vs ${base.visibleChars} chars in v0; target is within ±5%).`
      );
    }
    if (bulletDelta !== 0) {
      warnings.push(
        `Soft check: Bullet count changed by ${bulletDelta > 0 ? '+' : ''}${bulletDelta} (${next.bulletCount} vs ${base.bulletCount} in v0).`
      );
    }
    if (changedLineRatioPct > 30) {
      warnings.push(
        `Soft check: ${changedLineRatioPct}% of body lines differ from v0 (recommended <= 30% for minimalistic edits).`
      );
    }
  }

  return {
    charDelta,
    charDeltaPct,
    bulletDelta,
    changedLines,
    changedLineRatioPct,
    warnings,
  };
}

export function applyLatexPatches(
  baseTex: string,
  patches: LatexPatch[]
): { tex: string; missingFinds: string[] } {
  let result = baseTex;
  const missingFinds: string[] = [];

  for (const p of patches) {
    if (!p.find) continue;
    if (!result.includes(p.find)) {
      missingFinds.push(p.find.slice(0, 80));
      continue;
    }
    result = result.replace(p.find, p.replace);
  }

  return { tex: result, missingFinds };
}

/**
 * Computes a clean line-by-line diff using LCS.
 */
export function computeLineDiff(textA: string, textB: string): DiffLine[] {
  const a = textA.split(/\r?\n/);
  const b = textB.split(/\r?\n/);
  const n = a.length;
  const m = b.length;

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'removed', text: a[i] });
      i++;
    } else {
      out.push({ type: 'added', text: b[j] });
      j++;
    }
  }
  while (i < n) {
    out.push({ type: 'removed', text: a[i++] });
  }
  while (j < m) {
    out.push({ type: 'added', text: b[j++] });
  }
  return out;
}
