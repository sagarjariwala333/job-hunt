import type { JobLink } from './db';

export interface DiscoveredEmail {
  email: string;
  category: 'hr_career' | 'fallback';
  source: string;
}

export interface EmailFinderResult {
  best_email: string;
  category: 'hr_career' | 'fallback' | 'none';
  all_emails: DiscoveredEmail[];
  checked_urls: string[];
}

const JOB_BOARD_HOSTS = [
  'linkedin.com',
  'indeed.com',
  'naukri.com',
  'glassdoor.com',
  'glassdoor.co.in',
  'wellfound.com',
  'angel.co',
  'internshala.com',
  'foundit.in',
  'instahyre.com',
  'monster.com',
  'ziprecruiter.com',
  'greenhouse.io',
  'lever.co',
  'workday.com',
  'myworkdayjobs.com',
  'ashbyhq.com',
  'smartrecruiters.com',
  'bamboohr.com',
  'duckduckgo.com',
  'google.com',
];

const JUNK_DOMAINS = [
  'example.com',
  'domain.com',
  'email.com',
  'sentry.io',
  'wixpress.com',
  'w3.org',
  'schema.org',
  'github.com',
  'cloudflare.com',
];

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

const HR_PREFIXES = [
  'hr',
  'career',
  'careers',
  'job',
  'jobs',
  'talent',
  'recruit',
  'recruiting',
  'recruitment',
  'hiring',
  'people',
  'campus',
  'intern',
  'internships',
  'resume',
  'cv',
];

function isValidCandidateEmail(email: string): boolean {
  const lower = email.toLowerCase();
  if (lower.length > 80) return false;
  if (/\.(png|jpg|jpeg|gif|svg|webp|css|js|woff|woff2|pdf)$/i.test(lower)) return false;
  const domain = lower.split('@')[1] || '';
  if (!domain || JUNK_DOMAINS.some((j) => domain === j || domain.endsWith(`.${j}`))) {
    return false;
  }
  return true;
}

function classifyEmail(email: string): 'hr_career' | 'fallback' {
  const local = (email.split('@')[0] || '').toLowerCase();
  if (HR_PREFIXES.some((p) => local === p || local.includes(p))) {
    return 'hr_career';
  }
  return 'fallback';
}

function extractEmailsFromText(text: string): string[] {
  const matches = text.match(EMAIL_REGEX) || [];
  const seen = new Set<string>();
  for (const raw of matches) {
    const clean = raw.replace(/^[./-]+|[./-]+$/g, '').toLowerCase();
    if (isValidCandidateEmail(clean)) {
      seen.add(clean);
    }
  }
  return Array.from(seen);
}

function isJobBoardUrl(urlStr: string): boolean {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    return JOB_BOARD_HOSTS.some((b) => host === b || host.endsWith(`.${b}`));
  } catch {
    return true;
  }
}

async function fetchHtml(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(5500),
      redirect: 'follow',
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('text/') && !ct.includes('html') && !ct.includes('xml')) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function discoverCompanyWebsiteViaSearch(company: string): Promise<string[]> {
  const q = encodeURIComponent(`${company} official website careers contact email`);
  const html = await fetchHtml(`https://html.duckduckgo.com/html/?q=${q}`);
  if (!html) return [];

  const urls: string[] = [];
  const hrefRegex = /uddg=([^&"']+)/g;
  let m: RegExpExecArray | null;
  while ((m = hrefRegex.exec(html)) !== null && urls.length < 4) {
    try {
      const decoded = decodeURIComponent(m[1]);
      if (decoded.startsWith('http') && !isJobBoardUrl(decoded)) {
        urls.push(decoded);
      }
    } catch {
      // ignore malformed URL
    }
  }
  return urls;
}

export async function findCompanyEmailForJob(params: {
  company: string;
  description: string;
  chatgpt_summary?: string;
  apply_url?: string;
  links?: JobLink[];
  company_website?: string;
}): Promise<EmailFinderResult> {
  const foundMap = new Map<string, DiscoveredEmail>();
  const addFound = (emails: string[], source: string) => {
    for (const email of emails) {
      if (!foundMap.has(email)) {
        foundMap.set(email, {
          email,
          category: classifyEmail(email),
          source,
        });
      }
    }
  };

  // 1. Check JD and summary first
  addFound(extractEmailsFromText(params.description || ''), 'Job Description');
  addFound(extractEmailsFromText(params.chatgpt_summary || ''), 'Summary');

  // 2. Gather candidate URLs
  const seedUrls: string[] = [];
  if (params.company_website?.trim()) {
    seedUrls.push(params.company_website.trim());
  }
  if (params.apply_url?.trim() && !isJobBoardUrl(params.apply_url)) {
    seedUrls.push(params.apply_url.trim());
  }
  for (const lnk of params.links || []) {
    if (lnk.url && !isJobBoardUrl(lnk.url)) {
      seedUrls.push(lnk.url);
    }
  }

  if (seedUrls.length === 0 && params.company.trim()) {
    const searched = await discoverCompanyWebsiteViaSearch(params.company.trim());
    seedUrls.push(...searched);
  }

  // Expand origins with common careers/contact paths
  const urlsToCheck = new Set<string>();
  for (const u of seedUrls.slice(0, 3)) {
    urlsToCheck.add(u);
    try {
      const origin = new URL(u).origin;
      urlsToCheck.add(origin);
      urlsToCheck.add(`${origin}/careers`);
      urlsToCheck.add(`${origin}/jobs`);
      urlsToCheck.add(`${origin}/contact`);
      urlsToCheck.add(`${origin}/contact-us`);
    } catch {
      // ignore invalid URL
    }
  }

  const checkedUrls = Array.from(urlsToCheck).slice(0, 8);
  await Promise.all(
    checkedUrls.map(async (url) => {
      const html = await fetchHtml(url);
      if (!html) return;
      // Also catch mailto: links and obfuscated [at] / (at)
      const normalized = html
        .replace(/mailto:/gi, ' ')
        .replace(/\s*\[at\]\s*|\s*\(at\)\s*/gi, '@')
        .replace(/\s*\[dot\]\s*|\s*\(dot\)\s*/gi, '.');
      addFound(extractEmailsFromText(normalized), url);
    })
  );

  // Also check DuckDuckGo snippet text directly for "<company> hr email" if still no HR email
  const hasHrSoFar = Array.from(foundMap.values()).some((e) => e.category === 'hr_career');
  if (!hasHrSoFar && params.company.trim()) {
    const q = encodeURIComponent(`"${params.company.trim()}" ("hr@" OR "careers@" OR "jobs@" OR "talent@") email`);
    const ddg = await fetchHtml(`https://html.duckduckgo.com/html/?q=${q}`);
    if (ddg) {
      addFound(extractEmailsFromText(ddg), 'Web Search');
    }
  }

  const allEmails = Array.from(foundMap.values()).sort((a, b) => {
    if (a.category !== b.category) {
      return a.category === 'hr_career' ? -1 : 1;
    }
    return a.email.localeCompare(b.email);
  });

  const best = allEmails[0];
  return {
    best_email: best ? best.email : '',
    category: best ? best.category : 'none',
    all_emails: allEmails,
    checked_urls: checkedUrls,
  };
}
