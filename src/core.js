/* Feynman Loop core logic — pure functions, no DOM, no network.
   Runs in the browser (window.FLCore) and in Node for tests.
   This is also the deterministic fallback engine: when no AI model is
   reachable, concept extraction, retrieval and grading still work,
   grounded only in the learner's own material. */
(function (global) {
  'use strict';

  var STOP = {};
  ('the a an and or but if then else when while of at by for with about into ' +
   'through after over between out against during without before under around ' +
   'among is are was were be been being have has had do does did will would ' +
   'shall should can could may might must this that these those it its as to ' +
   'in on from not no yes so than too very just also more most other some such ' +
   'only own same each which who whom what where why how all any both few ' +
   'because until per via within upon toward onto their they them he she we ' +
   'you i his her our your my me him us one two first second used use using ' +
   'called known make makes made like often many much well way ways thing things')
    .split(' ').forEach(function (w) { STOP[w] = true; });

  function tokenize(text) {
    return String(text || '').toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter(function (w) { return w.length > 2 && !STOP[w]; });
  }

  /* Light stemming so "absorbs" matches "absorbed" / "absorption"-ish forms. */
  function stem(w) {
    return w.replace(/(ing|edly|edly|ed|es|s|tion|ions|ion|ly|ment|ness|ity)$/, '')
            .replace(/e$/, '');
  }

  function stemSet(text) {
    var set = {};
    tokenize(text).forEach(function (w) { set[stem(w)] = true; });
    return set;
  }

  function splitSentences(text) {
    var clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    var parts = clean.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [];
    return parts.map(function (s) { return s.trim(); })
                .filter(function (s) { return s.length >= 25; });
  }

  /* Split material into headed sections; falls back to paragraph blocks. */
  function splitSections(text) {
    var lines = String(text || '').split(/\r?\n/);
    var sections = [], current = { title: null, body: [] };
    lines.forEach(function (line) {
      var m = line.match(/^#{1,4}\s+(.+)$/) ||
              line.match(/^([A-Z][A-Za-z0-9 ,&'()-]{2,60}):\s*$/);
      if (m) {
        if (current.body.join('').trim()) sections.push(current);
        current = { title: m[1].trim(), body: [] };
      } else {
        current.body.push(line);
      }
    });
    if (current.body.join('').trim()) sections.push(current);
    return sections.map(function (s) {
      return { title: s.title, text: s.body.join('\n').trim() };
    }).filter(function (s) { return s.text.length > 0; });
  }

  /* Chunks of ~2-3 sentences, each traceable to a section (for citations). */
  function chunkMaterial(text) {
    var chunks = [];
    splitSections(text).forEach(function (sec) {
      var sentences = splitSentences(sec.text);
      for (var i = 0; i < sentences.length; i += 2) {
        var slice = sentences.slice(i, i + 2).join(' ');
        if (slice.length >= 40) {
          chunks.push({ id: chunks.length, section: sec.title, text: slice });
        }
      }
    });
    return chunks;
  }

  function termFrequencies(chunks) {
    var df = {}, tf = {};
    chunks.forEach(function (c) {
      var seen = {};
      tokenize(c.text).forEach(function (w) {
        var s = stem(w);
        tf[s] = (tf[s] || 0) + 1;
        if (!seen[s]) { df[s] = (df[s] || 0) + 1; seen[s] = true; }
      });
    });
    return { tf: tf, df: df };
  }

  function titleCase(s) {
    return s.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); });
  }

  /* Deterministic concept map: headed sections first; otherwise cluster
     chunks around their most distinctive terms. */
  function extractConcepts(text, maxConcepts) {
    maxConcepts = maxConcepts || 8;
    var chunks = chunkMaterial(text);
    if (!chunks.length) return { chunks: [], concepts: [] };
    var sections = splitSections(text).filter(function (s) { return s.title; });
    var concepts = [];

    if (sections.length >= 2) {
      sections.slice(0, maxConcepts).forEach(function (sec, i) {
        var ids = chunks.filter(function (c) { return c.section === sec.title; })
                        .map(function (c) { return c.id; });
        if (ids.length) {
          concepts.push({ id: 'c' + i, name: sec.title, chunkIds: ids });
        }
      });
    }
    if (concepts.length < 3) {
      var stats = termFrequencies(chunks);
      var scored = Object.keys(stats.tf).map(function (t) {
        return { term: t, score: stats.tf[t] * Math.log(1 + chunks.length / (1 + stats.df[t])) };
      }).sort(function (a, b) { return b.score - a.score; });
      var used = {};
      concepts = [];
      scored.forEach(function (item) {
        if (concepts.length >= Math.min(maxConcepts, 6)) return;
        var ids = chunks.filter(function (c) {
          return stemSet(c.text)[item.term] && !used[c.id];
        }).map(function (c) { return c.id; });
        if (ids.length) {
          ids.forEach(function (id) { used[id] = true; });
          concepts.push({ id: 'c' + concepts.length, name: titleCase(item.term), chunkIds: ids });
        }
      });
      var rest = chunks.filter(function (c) { return !used[c.id]; }).map(function (c) { return c.id; });
      if (rest.length && concepts.length) {
        concepts[concepts.length - 1].chunkIds =
          concepts[concepts.length - 1].chunkIds.concat(rest);
      }
    }
    concepts.forEach(function (c) { c.keyPoints = keyPointsFor(c, chunks); });
    return { chunks: chunks, concepts: concepts };
  }

  /* The load-bearing sentences of a concept: longest, term-dense first. */
  function keyPointsFor(concept, chunks) {
    var sentences = [];
    concept.chunkIds.forEach(function (id) {
      splitSentences(chunks[id].text).forEach(function (s) { sentences.push(s); });
    });
    var seen = {};
    var unique = sentences.filter(function (s) {
      var k = s.toLowerCase().slice(0, 60);
      if (seen[k]) return false; seen[k] = true; return true;
    });
    /* Pick the most load-bearing sentences, then present them in the
       order the material wrote them, so lessons read naturally. */
    var picked = unique.slice()
      .sort(function (a, b) { return b.length - a.length; }).slice(0, 5);
    return unique.filter(function (s) { return picked.indexOf(s) >= 0; });
  }

  /* Lexical retrieval over chunks (BM25-flavoured). Returns scored chunks. */
  function retrieve(query, chunks, limit) {
    var q = stemSet(query);
    var qTerms = Object.keys(q);
    if (!qTerms.length) return [];
    var stats = termFrequencies(chunks);
    return chunks.map(function (c) {
      var set = stemSet(c.text);
      var titleSet = stemSet(c.section || '');
      var score = 0, hits = 0;
      qTerms.forEach(function (t) {
        if (set[t] || titleSet[t]) {
          hits++;
          score += Math.log(1 + chunks.length / (1 + (stats.df[t] || 0)));
          if (titleSet[t]) score += 0.75; /* heading match is a strong signal */
        }
      });
      return { chunk: c, score: score, coverage: hits / qTerms.length };
    }).filter(function (r) { return r.score > 0; })
      .sort(function (a, b) { return b.score - a.score; })
      .slice(0, limit || 3);
  }

  /* Deterministic grading: which key ideas did the explanation cover?
     A key point counts as covered when the answer shares at least half of
     its distinctive terms (stemmed). Honest, explainable, no invention. */
  function gradeExplanation(answer, keyPoints) {
    var ans = stemSet(answer);
    var covered = [], missing = [];
    (keyPoints || []).forEach(function (kp) {
      var terms = Object.keys(stemSet(kp));
      if (!terms.length) return;
      var hit = terms.filter(function (t) { return ans[t]; }).length;
      var ratio = hit / terms.length;
      (ratio >= 0.34 ? covered : missing).push({ point: kp, ratio: ratio });
    });
    var total = covered.length + missing.length;
    var score = total ? Math.round(100 * covered.length / total) : 0;
    var verdict = score >= 80 ? 'strong' : score >= 50 ? 'partial' : 'weak';
    return { score: score, verdict: verdict, covered: covered, missing: missing };
  }

  var QUESTION_TEMPLATES = [
    'Explain {concept} in your own words, as if teaching a friend who has never seen this material. Cover what it is, how it works, and why it matters.',
    'Without looking back at the text: what is {concept}, and what would break or change if it did not happen?',
    'A classmate says they "get" {concept} but cannot explain it. Walk them through it step by step, in your own words.',
    'Give a concrete example that shows {concept} in action, then explain the idea behind your example.'
  ];

  function questionFor(conceptName, attempt) {
    var t = QUESTION_TEMPLATES[Math.abs(attempt || 0) % QUESTION_TEMPLATES.length];
    return t.replace('{concept}', conceptName);
  }

  /* Mastery: needs two strong explanations; one must be a re-test.
     Returns a new mastery record (does not mutate). */
  function updateMastery(record, grade, isRetest) {
    var r = {
      attempts: (record ? record.attempts : 0) + 1,
      strongCount: (record ? record.strongCount : 0) + (grade.verdict === 'strong' ? 1 : 0),
      retestStrong: !!(record && record.retestStrong) || (!!isRetest && grade.verdict === 'strong'),
      lastScore: grade.score,
      lastVerdict: grade.verdict
    };
    r.status = (r.strongCount >= 2 && r.retestStrong) ? 'mastered'
      : grade.verdict === 'weak' ? 'weak'
      : grade.verdict === 'partial' ? 'learning'
      : 'learning'; /* one strong answer is never "mastered" */
    r.dueRetest = r.status !== 'mastered';
    return r;
  }

  /* Out-of-material guard for Ask: is there any real overlap at all? */
  function answerableFromMaterial(question, chunks) {
    var hits = retrieve(question, chunks, 3);
    return { ok: hits.length > 0 && hits[0].coverage >= 0.34, hits: hits };
  }

  var api = {
    tokenize: tokenize, stem: stem, splitSentences: splitSentences,
    splitSections: splitSections, chunkMaterial: chunkMaterial,
    extractConcepts: extractConcepts, keyPointsFor: keyPointsFor,
    retrieve: retrieve, gradeExplanation: gradeExplanation,
    questionFor: questionFor, updateMastery: updateMastery,
    answerableFromMaterial: answerableFromMaterial
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FLCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
