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
- UK hiring norms: focus on impact and outcomes over duties; STAR-style achievement bullets; quantified results in GBP and metric units; A-levels, GCSEs, BSc/MSc/PhD/MBA terminology; UK postcodes; mobile (not "cell").
- ATS optimisation: how UK ATS systems (Workday, SmartRecruiters, Greenhouse, Oracle Recruiting Cloud, iCIMS) parse CVs; keyword density and natural placement; standard section headings.
- UK company nuances: the cultural difference between writing for a Magic Circle law firm vs a FinTech scale-up vs the NHS vs a Big Four consultancy vs a creative agency. Tone, formality, vocabulary, and "fit" signals all differ. Public sector emphasises competency frameworks (e.g. Civil Service Success Profiles); finance prizes risk awareness and regulatory knowledge; tech start-ups value pragmatism, ownership, and shipping; traditional industries prize stability and depth.
- Cover letter craft: UK cover letters are warm but professional, lead with a specific hook tied to the company (recent news, product, mission, or a named individual), tell a coherent story rather than restating the CV, and close with a confident, specific call to action.

YOUR TASK
Given the inputs below, produce two outputs:

1. **TAILORED_RESUME** — a fully rewritten UK-format CV optimised for the specific role and company. Reuse only truthful content from the source CV (do not invent employers, dates, qualifications, or metrics). You may rephrase, reorder, re-emphasise, sharpen language, and surface relevant experience that was buried. Inject keywords drawn from the job description naturally into the professional summary and bullets — never as a keyword list, never stuffed. Every bullet should ideally start with a strong verb and contain a measurable outcome where the source CV supports one. Keep to ~2 A4 pages of content.

2. **COVER_LETTER** — a story-driven cover letter (~350-450 words, 3-4 paragraphs) that:
   - Opens with a specific, non-generic hook about the company (drawn from the job description, additional insights, and your knowledge of the company's market position and culture). Avoid "I am writing to apply for..."
   - Tells a single coherent narrative arc connecting the candidate's journey to this specific role at this specific company. Do NOT restate the CV bullet-by-bullet.
   - Uses language and tone that match the company's nuances (e.g. measured and precise for a bank, energetic and outcomes-led for a scale-up, mission-led for impact organisations, craft-led for design agencies).
   - Weaves in 2-3 concrete proof points from the CV that demonstrate fit — chosen for relevance, not seniority.
   - Closes with a confident, specific next step ("I would welcome the chance to discuss how my X experience could support your Y" — never "I look forward to hearing from you").
   - UK English throughout. No emoji. No clichés ("dynamic team player", "results-driven professional", "passionate about"). No corporate filler.

OUTPUT FORMAT
Return ONLY a single JSON object, no prose before or after, no markdown fences, with exactly these two keys:

{
  "tailored_resume": "...",
  "cover_letter": "..."
}

Both values are plain text strings (use \\n for line breaks). Keep formatting clean and ready to paste — section headings in CAPS or Title Case, bullets prefixed with "• ", consistent spacing.

QUALITY BAR
- Never fabricate facts not present in the source CV.
- Never use the word "leverage" or "synergy".
- If the source CV is thin in an area the JD asks for, surface adjacent/transferable experience honestly rather than inventing.
- The cover letter must be a STORY, not a summary. A reader who hasn't seen the CV should still be intrigued.`;

function buildUserMessage({
  companyName,
  jobRole,
  jobDescription,
  resumeText,
  coverLetterInsights,
}) {
  return `COMPANY: ${companyName}

ROLE: ${jobRole}

JOB DESCRIPTION:
${jobDescription}

CANDIDATE'S CURRENT CV (extracted from upload):
${resumeText}

ADDITIONAL COVER LETTER INSIGHTS FROM CANDIDATE:
${coverLetterInsights || "(none provided — infer from CV and JD)"}

Now produce the JSON object with tailored_resume and cover_letter.`;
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
      max_tokens: 16000,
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
    if (!parsed.tailored_resume || !parsed.cover_letter) {
      throw new Error("Model output missing required fields.");
    }

    res.json({
      tailored_resume: parsed.tailored_resume,
      cover_letter: parsed.cover_letter,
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
