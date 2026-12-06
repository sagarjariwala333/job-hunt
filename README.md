# JobHunt MCP

A completely free, AI-powered job search application where **ChatGPT** acts as the AI engine via **MCP (Model Context Protocol)** and your local app stores jobs, resumes, match scores, cover letters, and an editable email queue in **SQLite**.

## Features
- **ChatGPT MCP Integration (`/mcp`)**:
  - `store_jobs` — Store jobs found in ChatGPT (full JD, necessary links, ChatGPT summary).
  - `list_jobs` / `get_job` — Let ChatGPT inspect your stored jobs.
  - `get_resume` — Share your uploaded resume text with ChatGPT.
  - `sync_job_match` — Sync match percentage, call probability / confidence score, verdict, gaps, and suggestions.
  - `sync_cover_letter` — Sync tailored cover letters from ChatGPT to the app.
  - `queue_email` — Queue application emails directly from ChatGPT.
- **Web App UI**:
  - **Jobs**: Search, filter, inspect JD, clickable links, ChatGPT summary, match & call score breakdown, and editable Cover Letter editor.
  - **Resume**: Upload PDF, DOCX, or TXT resumes, preview extracted text, and switch active resume.
  - **Email Queue**: Queue emails from both the app and ChatGPT, edit recipient/subject/body/attachments (Resume + auto-generated Cover Letter PDF), and send via free Gmail SMTP (or test with Dry Run mode).

## Run Locally
```bash
npm install
npm run dev
```
- Web UI: `http://localhost:5173`
- Backend API & MCP Server: `http://localhost:3001` (`http://localhost:3001/mcp`)

## Connect to ChatGPT (Free)
Expose your local MCP endpoint over HTTPS using Cloudflare Quick Tunnel:
```bash
npx cloudflared tunnel --url http://localhost:3001
```
Then add `https://<your-tunnel>.trycloudflare.com/mcp` as an MCP connector in ChatGPT Developer Mode.
