# Feynman Loop — a tutor that checks real understanding

**Live demo:** https://eday25.github.io/feynman-loop/ · **Demo video:** coming before the deadline
**Built solo for the Edvinci AI Hackathon 2026** (11–13 Dec 2026).

> Problem statement PS-01 (AI for Learning): "Turn any study material into a
> tutor that checks real understanding."

## The problem
Summaries and ready-made answers make learners *feel* they understand without
actually mastering the material. The night before an exam, a student re-reads
slides, nods along, and still cannot explain the ideas in their own words.

## Who it's for
A student preparing for an exam from their own slides and notes — or a
bootcamp learner working through their course notes — who wants to find the
gaps in their understanding before the exam does.

## How AI helps (the core work)
- **Concept map from your material:** paste or upload your own notes
  (text, Markdown, .txt/.md file, or PDF). The app extracts the concepts in
  *your* material — nothing is taught from outside it.
- **One concept at a time:** the tutor teaches a single concept, grounded in
  cited passages from your material, then asks an open question.
- **Explain it back:** you explain the concept in your own words. The tutor
  grades your explanation against the source material and names the specific
  gaps — ideas you missed, not just a score.
- **Weak concepts come back:** anything you explain poorly is re-tested later
  with a *different* question, until you can explain it cleanly. A mastery
  report tracks every concept; progress is kept in your browser.
- **Ask the tutor:** questions are answered only from your material, with
  citations. If your material doesn't contain the answer, it says so.

## When the AI gets it wrong
- Every teaching point and grade cites the exact passage it came from.
- Out-of-material questions get an explicit "not in your material" answer
  instead of an invented one.
- You can flag a bad question and get a regenerated one.
- Provider fallback chain: a free hosted model is tried first; you may add
  your own free Gemini/Groq key in Settings; if no model is reachable, a
  deterministic grounded engine (concept extraction, lexical retrieval,
  keyword-coverage grading) keeps the full loop working offline. The UI
  always shows which engine answered.
- One correct answer never marks a concept "mastered" — mastery needs two
  clean explanations, at least one of them a re-test with a new question.

## Try it in 30 seconds
1. Open https://eday25.github.io/feynman-loop/ (no sign-up, no API key).
2. Click **Try the sample material** — or paste your own notes.
3. Pick a concept, read the grounded mini-lesson, explain it back in your
   own words, and see exactly which ideas you missed.

## How it works
Static single-page app (vanilla HTML/CSS/JS, no build step). State lives in
`localStorage`; there is no account and no database, and your material never
leaves your browser except the passages sent to the model you choose.
- `src/core.js` — pure logic: chunking, concept extraction, retrieval,
  grading, mastery. Unit-tested, runs in browser and Node.
- `src/ai.js` — model client: provider chain, timeouts, JSON validation.
- `src/app.js` — UI and session flow.
- `tests/` — core logic tests (`node --test`).

## Run it locally
```bash
git clone https://github.com/Eday25/feynman-loop
cd feynman-loop
python3 -m http.server 8000   # then open http://localhost:8000
node --test                   # run the core tests
```
No environment variables and no API key are required. Optionally, paste your
own free Gemini or Groq key in the app's Settings — it is stored only in
your browser's localStorage and sent only to that provider.

## Libraries, APIs and tools used
- pdf.js (Mozilla, via CDN) — extracts text from uploaded PDFs in-browser.
- Pollinations text API (free, no key) — default hosted model.
- Google Gemini / Groq APIs — optional, with the user's own free key.
- GitHub Pages — hosting. No starter template; written from scratch.

## AI coding assistant disclosure
Built solo by Edi Sulistiyanto during the hackathon window
(11 Dec 22:30 – 13 Dec 22:30 WIB). An AI coding assistant (Muse) was used
for code generation, tests and documentation under the author's direction;
the author reviewed and tested the result. Commit history shows the build
from kickoff to deadline.

## What I'd build next
Voice explanations with speech feedback, spaced-repetition scheduling across
days, and a shareable mastery report for teachers.

## Mini-eval (deterministic engine, run 11 Dec 2026)
22 scripted cases on the sample material: per-concept grading of a complete
explanation (must be "strong") and a vague one (must be "weak"), plus
5 out-of-material questions (must be refused) and 5 in-material questions
(must be answerable). Result: **22/22 passed**. Core logic tests: `node --test`
(9 tests). AI grading is additionally constrained to the source passages and
falls back to this engine whenever the model is unreachable or returns
invalid JSON.

## Screenshots
![Feynman Loop](docs/screenshots/app.png)
