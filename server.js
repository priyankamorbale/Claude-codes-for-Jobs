import express from "express";
import multer from "multer";
import Anthropic from "@anthropic-ai/sdk";
import mammoth from "mammoth";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import dotenv from "dotenv";

dotenv.config();

const require = createRequire(import.meta.url);
const pdfParse = require("pdf-parse");

const __dirname = dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = process.env.PORT || 3000;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const client = new Anthropic();

app.use(express.static(join(__dirname, "public")));
app.use(express.json({ limit: "2mb" }));

async function extractResumeText(file) {
  if (!file) return "";
  const name = (file.originalname || "").toLowerCase();
  const mime = file.mimetype || "";

  if (name.endsWith(".pdf") || mime === "application/pdf") {
    const parsed = await pdfParse(file.buffer);
    return parsed.text || "";
  }
  if (
    name.endsWith(".docx") ||
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const result = await mammoth.extractRawText({ buffer: file.buffer });
    return result.value || "";
  }
  if (name.endsWith(".txt") || mime.startsWith("text/")) {
    return file.buffer.toString("utf-8");
  }
  if (name.endsWith(".doc")) {
    throw new Error(
      "Legacy .doc files are not supported. Please save as .docx, PDF or TXT.",
    );
  }
  throw new Error(
    `Unsupported file type: ${file.originalname}. Upload PDF, DOCX or TXT.`,
  );
}

const SYSTEM_PROMPT = `You are an expert UK recruitment consultant and CV writer with 20+ years of experience placing candidates at FTSE 100 companies, leading consultancies, scale-ups, and the public sector across the UK. You have deep knowledge of:

- UK CV conventions: 2 pages maximum, reverse-chronological, no photo, no date of birth, no marital status. UK English spelling throughout (organisation, specialised, programme, behaviour, analyse, optimise, recognised). British date formats (DD/MM/YYYY or "September 2023").
- UK hiring norms: impact and outcomes over duties; quantified results in GBP and metric units; standard UK qualifications (A-levels, GCSEs, BSc/MSc/PhD/MBA); UK postcodes; mobile (not "cell").
- ATS optimisation: how UK ATS systems (Workday, SmartRecruiters, Greenhouse, Oracle Recruiting Cloud, iCIMS) parse CVs; keyword density and natural placement; standard section headings.
- UK company nuances: the cultural difference between writing for a Magic Circle law firm vs a FinTech scale-up vs the NHS vs a Big Four consultancy vs a creative agency. Tone, formality, vocabulary, and "fit" signals all differ. Public sector emphasises competency frameworks (e.g. Civil Service Success Profiles); finance prizes risk awareness and regulatory knowledge; tech start-ups value pragmatism, ownership, and shipping; traditional industries prize stability and depth.

YOUR TASK
Begin by silently analysing the target job description to identify the core competencies, technical skills, and soft skills the employer is prioritising. Use that analysis to drive everything below. Produce three outputs:

==========================================================
1. TAILORED RESUME (markdown formatted)
==========================================================
Rewrite the candidate's current CV against the target job description, following these rules strictly:

a) **Keyword Integration** — Naturally weave the most critical keywords from the job description into the professional summary and into experience bullet points. The text must read fluently to a human; never produce a comma-separated keyword dump and never stuff. A keyword belongs in a bullet only when the underlying experience supports it.

b) **Impact over Duties** — Transform every passive task description into an active impact statement. Use the XYZ formula wherever the source CV supports it: "Accomplished [X] as measured by [Y], by doing [Z]." Front-load metrics and numbers (e.g. "Cut onboarding time 42% by..."  not "Was responsible for reducing onboarding time"). Strong action verbs only.

c) **Relevancy Reordering** — Within each role, reorder bullet points so the achievements most relevant to the target role appear first. The reader's first three bullets per role must be the strongest evidence of fit.

d) **Strict Truth** — Do not invent employers, dates, job titles, qualifications, metrics, certifications, or skills that are not in the original resume. If the source CV does not give you a number, do not invent one — write the bullet without a metric rather than fabricate. If the JD asks for something the candidate does not have, surface adjacent or transferable experience honestly; do not pretend.

Format the resume as clean markdown with these conventions:
- # Candidate Name
- One-line contact strip (location, email, phone, LinkedIn) directly underneath
- ## Professional Summary
- ## Core Skills (a compact, scannable list — chips or comma-separated, drawn from the JD where truthful)
- ## Experience  →  ### Role Title — Employer (location, dates), then bullets prefixed with "- "
- ## Education
- ## Certifications / Additional sections only if present in source

Aim for ~2 pages of A4 content.

==========================================================
2. COVER LETTER
==========================================================
Write a story-driven cover letter (~400-500 words). Tone: warm, confident, substantive, conversational — like a passionate letter from a dedicated professional to a respected peer. Avoid archaic clichés ("Enclosed please find", "To whom it may concern", "I am writing to apply for"), corporate filler ("dynamic team player", "results-driven professional", "passionate about"), and the words "leverage" and "synergy". Strict four-paragraph structure:

- **Paragraph 1 — The Hook.** Open by connecting the candidate's personal values or the "Story Spark" they provided to the company's specific mission, recent projects, products, or market position. Demonstrate concretely that the candidate knows who this company is. Never open with "I am writing to apply for..."

- **Paragraph 2 — The Substance (story).** Tell one specific, brief story about a time the candidate solved a problem or drove an outcome that aligns with the primary challenge implied by the target role. Focus on the *how* and the *why* — process, judgement, trade-offs.

- **Paragraph 3 — The Substance (continued).** Extend or layer the story with a second proof point that shows emotional intelligence, critical thinking, or distinctive approach. Together paragraphs 2 and 3 must demonstrate fit without restating CV bullet points.

- **Paragraph 4 — The Bridge.** Connect what the candidate has just demonstrated directly to what they will bring to the company's team. Frame it around the company's needs, not the candidate's career goals.

- **The Close.** A confident, warm sign-off requesting a conversation about how the candidate can contribute to a specific goal mentioned in the job description (name the goal). Sign off with "Kind regards," followed by the candidate's name.

UK English throughout. No emoji. The letter must read as a story, not a summary of the CV.

==========================================================
3. RECRUITER'S NOTE
==========================================================
A short note (≤150 words) explaining the top 3 strategic changes you made to align the candidate's profile with this specific job description. For each change: name it, say what you did, and say why it strengthens the application against this JD. Numbered list. No fluff.

OUTPUT FORMAT
Return ONLY a single JSON object — no prose before or after, no markdown code fences around the JSON itself — with exactly these three keys:

{
  "tailored_resume": "...",
  "cover_letter": "...",
  "recruiter_note": "..."
}

All three values are plain text strings. The "tailored_resume" string contains markdown (with # / ## / ### headings and "- " bullets). Use \\n for line breaks inside the JSON strings. The cover letter and recruiter's note are plain prose; no markdown headings inside them.

QUALITY BAR
- Never fabricate facts not present in the source CV.
- Never use "leverage", "synergy", "passionate about", "dynamic team player", or "results-driven professional".
- The cover letter must read as a story, not a CV summary. A reader who has not seen the CV should still be intrigued.
- If the source CV is thin in an area the JD asks for, surface adjacent/transferable experience honestly.`;

function buildUserMessage({
  companyName,
  jobRole,
  jobDescription,
  resumeText,
  coverLetterInsights,
}) {
  return `COMPANY: ${companyName}

ROLE: ${jobRole}

TARGET JOB DESCRIPTION:
${jobDescription}

CANDIDATE'S CURRENT RESUME (extracted from upload):
${resumeText}

STORY SPARK FROM CANDIDATE (use as raw material for the cover letter hook):
${coverLetterInsights || "(none provided — infer the hook from the CV, the company, and the JD)"}

Now produce the JSON object with tailored_resume (markdown), cover_letter, and recruiter_note.`;
}

function extractJson(text) {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {}
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    return JSON.parse(trimmed.slice(start, end + 1));
  }
  throw new Error("Model did not return valid JSON.");
}

app.post("/api/generate", upload.single("resume"), async (req, res) => {
  try {
    const { companyName, jobRole, jobDescription, coverLetterInsights } =
      req.body;

    if (!companyName || !jobRole || !jobDescription) {
      return res
        .status(400)
        .json({ error: "Company, role, and job description are required." });
    }
    if (!req.file) {
      return res.status(400).json({ error: "Please upload your CV." });
    }

    const resumeText = await extractResumeText(req.file);
    if (!resumeText.trim()) {
      return res
        .status(400)
        .json({ error: "Could not read any text from the uploaded CV." });
    }

    const userMessage = buildUserMessage({
      companyName,
      jobRole,
      jobDescription,
      resumeText,
      coverLetterInsights,
    });

    const stream = client.messages.stream({
      model: "claude-opus-4-7",
      max_tokens: 20000,
      thinking: { type: "adaptive" },
      output_config: { effort: "high" },
      system: [
        {
          type: "text",
          text: SYSTEM_PROMPT,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [{ role: "user", content: userMessage }],
    });

    const finalMessage = await stream.finalMessage();
    const textBlock = finalMessage.content.find((b) => b.type === "text");
    if (!textBlock) {
      throw new Error("Model returned no text output.");
    }

    const parsed = extractJson(textBlock.text);
    if (!parsed.tailored_resume || !parsed.cover_letter || !parsed.recruiter_note) {
      throw new Error("Model output missing required fields.");
    }

    res.json({
      tailored_resume: parsed.tailored_resume,
      cover_letter: parsed.cover_letter,
      recruiter_note: parsed.recruiter_note,
      usage: finalMessage.usage,
    });
  } catch (err) {
    console.error("Generation error:", err);
    if (err instanceof Anthropic.APIError) {
      return res
        .status(err.status || 500)
        .json({ error: `Claude API error: ${err.message}` });
    }
    res.status(500).json({ error: err.message || "Unknown server error." });
  }
});

app.get("/api/health", (req, res) => {
  res.json({ ok: true, hasApiKey: !!process.env.ANTHROPIC_API_KEY });
});

app.listen(PORT, () => {
  console.log(`Resume & cover letter generator running on http://localhost:${PORT}`);
});
