// server.mjs — Formula Guru backend (vision → Shades EQ JSON)
// ------------------------------------------------------------

import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import fs from 'fs/promises';
import path from 'path';
import cors from 'cors';
import OpenAI from 'openai';

const app = express();
app.use(cors()); // <— allow iOS app / any origin to call your API
app.use(express.json());

const upload = multer({ dest: 'uploads/' });
const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Allow overriding the model via env if you want.
const MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';

// Minimal, unbiased instructions (lets the model pick N/V/A/G etc. freely)
const SYSTEM_PROMPT = `
You are “Formula Guru”, a master colorist. Analyze a single inspiration hair photo
and return ONE Shades EQ gloss plan as JSON only — no prose, no extra keys.

Rules:
- Do NOT copy/paste the same formula every time. Tailor to the actual photo.
- If the image clearly has no visible root shadow/smudge, set "roots" to null.
- Prefer cool/ash/violet choices when hair looks cool or silver; prefer warm/golden/copper when the look is warm.
- Use realistic timing (10–20 min) and short, descriptive notes.
- If something is not present in the photo, do not invent it.

Return EXACTLY this JSON schema (values tailored to the image):
{
  "analysis": "1–2 sentence view of the look & level(s)",
  "roots":    { "formula": "…", "timing": "…", "note": "…" } | null,
  "melt":     { "formula": "…", "timing": "…", "note": "…" } | null,
  "ends":     { "formula": "…", "timing": "…", "note": "…" } | null,
  "processing": ["Step 1", "Step 2", "Step 3"],
  "confidence": 0.0
}
`;

// Health check (nice for Render)
app.get('/', (_req, res) => res.send('Formula Guru API OK'));

// Main endpoint
app.post('/analyze', upload.single('photo'), async (req, res) => {
  const DEBUG = process.env.DEBUG === '1';

  try {
    if (!process.env.OPENAI_API_KEY) {
      return res.status(401).json({
        error: "Missing OPENAI_API_KEY. Set it in your .env or hosting env."
      });
    }

    if (!req.file) {
      return res.status(400).json({ error: "No photo uploaded (field must be 'photo')." });
    }

    // Build data URL from upload
    const mime = req.file.mimetype || 'image/jpeg';
    const b64  = await fs.readFile(req.file.path, { encoding: 'base64' });
    const dataUrl = `data:${mime};base64,${b64}`;

    if (DEBUG) {
      console.log('Received image:', {
        name: req.file.originalname,
        mime,
        bytes: req.file.size
      });
    }

    // Call OpenAI (JSON mode) with image
    const rsp = await client.chat.completions.create({
      model: MODEL,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Analyze this photo and return the JSON only.' },
            { type: 'image_url', image_url: { url: dataUrl } }
          ]
        }
      ]
    });

    const raw = rsp.choices?.[0]?.message?.content?.trim() || '';
    if (DEBUG) {
      const preview = raw.length > 500 ? raw.slice(0, 500) + '…' : raw;
      console.log('RAW model JSON:', preview);
    }

    // Parse and return
    let json;
    try {
      json = JSON.parse(raw);
    } catch {
      // If the model returned something non-JSON, wrap it for visibility
      return res.status(502).json({
        error: 'Model returned invalid JSON',
        raw
      });
    }

    return res.json(json);
  } catch (err) {
    console.error('✗ Server error:', err);
    return res.status(500).json({
      error: 'Server error (check logs / billing / model JSON).',
      detail: err?.message ?? String(err)
    });
  } finally {
    // Clean up temp file
    try { if (req.file?.path) await fs.unlink(req.file.path); } catch {}
  }
});

// Port + start
const PORT = process.env.PORT || 8787;
app.listen(PORT, () => {
  console.log(`✅ Formula Guru backend running at http://localhost:${PORT}`);
});
