import React, { useState } from 'react';
import { Check, Copy, Plug, Terminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

const PROMPTS = [
  {
    title: '1. Store Jobs Found in ChatGPT',
    prompt:
      'Store these jobs in my job-hunt application database using the store_jobs tool. Include the full job description, necessary links, apply_url, and a concise summary for each.',
  },
  {
    title: '2. Match Resume & Sync Probability Score',
    prompt:
      'Fetch my active resume with get_resume and compare it against my stored jobs (list_jobs / get_job). For each job, identify skill gaps, give a match percentage (0-100), suggestions, whether I will get a call, and a call probability / confidence score (0-100). Then sync it with my application using sync_job_match.',
  },
  {
    title: '3. Generate & Sync Cover Letter',
    prompt:
      'Write a tailored cover letter for Job #1 using my resume and the job description, and sync it with my application using sync_cover_letter.',
  },
  {
    title: '4. Tailor 1-Page LaTeX Resume (Preserves Layout)',
    prompt:
      'Fetch my master .tex resume with get_resume and tailor it for Job #1 to address the identified gaps. Keep ALL LaTeX preamble, packages, and layout macros unchanged—only edit text/bullets, and ensure it stays strictly 1 page. Sync it using sync_tailored_resume (if it exceeds 1 page, shorten bullets and re-sync).',
  },
  {
    title: '5. Queue Application Email from ChatGPT',
    prompt:
      'Queue an email to hiring@company.com for Job #1 using queue_email, attaching my tailored resume and cover letter.',
  },
];

export const McpGuideView: React.FC = () => {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const copyText = (text: string, idx: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  };

  return (
    <div className="max-w-4xl space-y-6">
      <Card className="p-6 space-y-4">
        <div className="flex items-center gap-2 text-primary font-semibold">
          <Plug className="w-5 h-5" />
          <h2>Connect This App to ChatGPT (100% Free via MCP)</h2>
        </div>
        <p className="text-sm text-foreground/85 leading-relaxed">
          Your Next.js server exposes a standard{' '}
          <strong className="text-foreground">Streamable HTTP MCP endpoint</strong> at{' '}
          <code className="px-1.5 py-0.5 bg-secondary border border-border rounded text-primary font-mono text-xs">
            http://localhost:3000/mcp
          </code>{' '}
          (rewritten to <code className="text-primary font-mono text-xs">/api/mcp</code>). Expose
          your local port 3000 for free using Cloudflare Quick Tunnel:
        </p>

        <div className="bg-secondary/70 border border-border rounded-xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-mono text-primary overflow-x-auto">
            <Terminal className="w-4 h-4 shrink-0" />
            <span>npx cloudflared tunnel --url http://localhost:3000</span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => copyText('npx cloudflared tunnel --url http://localhost:3000', 99)}
            className="shrink-0"
          >
            {copiedIdx === 99 ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            Copy
          </Button>
        </div>

        <ol className="text-sm text-foreground/85 space-y-2 list-decimal pl-5">
          <li>
            Copy the <code className="text-primary font-mono text-xs">https://...trycloudflare.com</code>{' '}
            URL printed by the tunnel and append{' '}
            <code className="text-primary font-mono text-xs">/mcp</code>.
          </li>
          <li>
            In ChatGPT, enable <strong className="text-foreground">Developer Mode</strong> (Settings
            &rarr; Connectors / Apps &rarr; Advanced) and create a new MCP Connector pointing to{' '}
            <code className="text-primary font-mono text-xs">
              https://&lt;your-tunnel&gt;.trycloudflare.com/mcp
            </code>
            .
          </li>
          <li>
            Available MCP Tools:{' '}
            <span className="font-mono text-xs text-muted-foreground">
              store_jobs, list_jobs, get_job, update_job, get_resume, sync_job_match,
              sync_cover_letter, sync_tailored_resume, queue_email
            </span>
            .
          </li>
        </ol>
      </Card>

      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground">Ready-to-Use ChatGPT Commands</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {PROMPTS.map((item, idx) => (
            <Card key={idx} className="p-4 flex flex-col justify-between gap-3">
              <div>
                <h4 className="text-xs font-semibold text-primary mb-1.5">{item.title}</h4>
                <p className="text-xs text-foreground/85 leading-relaxed">{item.prompt}</p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => copyText(item.prompt, idx)}
                className="self-end"
              >
                {copiedIdx === idx ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copy Prompt
                  </>
                )}
              </Button>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
};
