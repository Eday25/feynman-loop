/* Feynman Loop UI + session flow.
   AI-first with an honest deterministic fallback: every AI task has a
   grounded local equivalent, and the engine badge always says which
   one answered. */
(function () {
  'use strict';
  var core = window.FLCore, ai = window.FLAI;
  var $ = function (id) { return document.getElementById(id); };

  var state = {
    material: '', chunks: [], concepts: [], activeId: null,
    mastery: {}, attempts: {}, flagged: 0
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function setEngine(name) { $('engineBadge').textContent = 'engine: ' + name; }
  function busy(btn, on, label) {
    btn.disabled = on;
    if (on && label) {
      btn.dataset.label = btn.textContent;
      btn.textContent = label;
    } else if (!on && btn.dataset.label) {
      btn.textContent = btn.dataset.label;
    }
  }
  function saveProgress() {
    try {
      localStorage.setItem('feynman-loop-progress', JSON.stringify({
        material: state.material, mastery: state.mastery, attempts: state.attempts
      }));
    } catch (e) {}
  }
  function loadProgress() {
    try { return JSON.parse(localStorage.getItem('feynman-loop-progress')); }
    catch (e) { return null; }
  }

  /* ---------- material intake ---------- */

  function buildTutor(material, sourceLabel) {
    material = (material || '').trim();
    if (material.length < 300) {
      $('materialStatus').textContent =
        'Please add a bit more material (a few paragraphs) so there are real concepts to learn.';
      return;
    }
    var built = core.extractConcepts(material, 8);
    if (!built.concepts.length) {
      $('materialStatus').textContent = 'Could not find concepts in that text — try longer paragraphs.';
      return;
    }
    state.material = material;
    state.chunks = built.chunks;
    state.concepts = built.concepts;
    state.activeId = null;
    $('materialStatus').textContent =
      'Tutor built from ' + sourceLabel + ': ' + built.concepts.length +
      ' concepts, ' + built.chunks.length + ' source passages.';
    setEngine('grounded engine (concept map)');
    renderConcepts();
    $('stepConcepts').classList.remove('hidden');
    $('stepAsk').classList.remove('hidden');
    $('stepLearn').classList.add('hidden');
    saveProgress();
    $('stepConcepts').scrollIntoView({ behavior: 'smooth', block: 'start' });
    refineConceptsWithAI(material);
  }

  /* AI may rename/merge concepts, but chunk grounding stays local and
     verifiable: AI names must map back to real chunks or be dropped. */
  function refineConceptsWithAI(material) {
    var outline = state.concepts.map(function (c) {
      return '- ' + c.name + ': ' + c.keyPoints[0];
    }).join('\n');
    ai.askJSON(
      'You are a tutor designer. Reply ONLY with JSON.',
      'From this study material outline, return {"concepts":[{"name":"short concept name","summary":"one sentence"}]} ' +
      'with 3-8 concepts, using ONLY ideas present in the outline. Keep names close to the outline headings.\n\n' + outline,
      function (j) { return j && Array.isArray(j.concepts) && j.concepts.length >= 2; }
    ).then(function (r) {
      var renamed = 0;
      r.json.concepts.forEach(function (ac) {
        var match = state.concepts.filter(function (c) {
          return core.retrieve(ac.name, c.chunkIds.map(function (id) { return state.chunks[id]; }), 1).length > 0;
        })[0];
        if (match && ac.summary) { match.summary = String(ac.summary).slice(0, 220); renamed++; }
      });
      if (renamed) { setEngine(r.engine + ' (concept summaries)'); renderConcepts(); }
    }).catch(function () { /* local concept map already works */ });
  }

  /* ---------- concept map + mastery ---------- */

  function statusOf(concept) {
    var m = state.mastery[concept.id];
    return m ? m.status : 'new';
  }

  function renderConcepts() {
    var map = $('conceptMap');
    map.innerHTML = '';
    state.concepts.forEach(function (c) {
      var st = statusOf(c);
      var m = state.mastery[c.id];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'concept' + (state.activeId === c.id ? ' active' : '');
      btn.innerHTML = '<strong>' + esc(c.name) + '</strong>' +
        '<small>' + esc(c.summary || (c.keyPoints[0] || '').slice(0, 90) + '…') + '</small><br>' +
        '<span class="pill ' + st + '">' +
        (st === 'new' ? 'not started' : st) +
        (m ? ' · last score ' + m.lastScore : '') +
        (m && m.dueRetest && st !== 'new' ? ' · re-test due' : '') +
        '</span>';
      btn.addEventListener('click', function () { openConcept(c.id); });
      map.appendChild(btn);
    });
    var total = state.concepts.length;
    var mastered = state.concepts.filter(function (c) { return statusOf(c) === 'mastered'; }).length;
    var weak = state.concepts.filter(function (c) { return statusOf(c) === 'weak'; });
    $('masteryReport').innerHTML =
      '<strong>Mastery report:</strong> ' + mastered + ' of ' + total +
      ' concepts mastered (mastery needs two strong explanations, one on a re-test).' +
      (weak.length ? ' Weak right now: ' + weak.map(function (c) { return esc(c.name); }).join(', ') + '.' : '') +
      '<div class="bar"><div class="fill" style="width:' +
      (total ? Math.round(100 * mastered / total) : 0) + '%"></div></div>';
  }

  /* ---------- teach + explain-back ---------- */

  function activeConcept() {
    return state.concepts.filter(function (c) { return c.id === state.activeId; })[0];
  }
  function passagesFor(concept) {
    return concept.chunkIds.map(function (id) { return state.chunks[id]; });
  }
  function isRetest(concept) {
    var m = state.mastery[concept.id];
    return !!(m && m.attempts > 0 && m.dueRetest);
  }

  function openConcept(id) {
    state.activeId = id;
    var concept = activeConcept();
    renderConcepts();
    $('stepLearn').classList.remove('hidden');
    $('learnTitle').textContent = concept.name;
    $('feedbackBox').classList.add('hidden');
    $('answerInput').value = '';
    $('retestTag').classList.toggle('hidden', !isRetest(concept));
    showQuestion(concept);
    teachConcept(concept);
    $('stepLearn').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function showQuestion(concept) {
    var attempt = (state.attempts[concept.id] || 0) + state.flagged;
    $('questionText').textContent = core.questionFor(concept.name, attempt);
  }

  function renderTeach(html, passages, engine) {
    $('teachBox').innerHTML = html;
    $('citationBox').innerHTML =
      '<details><summary>Source passages from your material (' + passages.length + ')</summary>' +
      passages.map(function (p) {
        return '<blockquote>' + esc(p.text) +
          (p.section ? '<br><small>— ' + esc(p.section) + '</small>' : '') + '</blockquote>';
      }).join('') + '</details>';
    setEngine(engine);
  }

  function teachConcept(concept) {
    var passages = passagesFor(concept);
    /* Instant grounded lesson first — the page never waits on a model. */
    renderTeach(
      '<p><strong>' + esc(concept.name) + '</strong></p>' +
      concept.keyPoints.slice(0, 3).map(function (kp) {
        return '<p>' + esc(kp) + '</p>';
      }).join('') +
      '<p class="hint">Read it, then close the loop: explain it back below without copying.</p>',
      passages, 'grounded engine (lesson)');

    var source = passages.map(function (p) { return p.text; }).join('\n');
    ai.askJSON(
      'You are a patient tutor. Teach ONLY from the source passages. Reply ONLY with JSON.',
      'Teach the concept "' + concept.name + '" in 3-5 short sentences, using only these passages. ' +
      'Do not add facts that are not in them. Return {"lesson":"...","question":"one open question that makes the learner explain the concept in their own words"}.\n\nPassages:\n' + source,
      function (j) { return j && typeof j.lesson === 'string' && j.lesson.length > 40; }
    ).then(function (r) {
      if (state.activeId !== concept.id) return;
      renderTeach('<p>' + esc(r.json.lesson) + '</p>' +
        '<p class="hint">Grounded in the passages below — check any claim against them.</p>',
        passages, r.engine + ' (lesson)');
      if (r.json.question && !(state.attempts[concept.id] > 0)) {
        $('questionText').textContent = String(r.json.question);
      }
    }).catch(function () { /* grounded lesson already shown */ });
  }

  function grade() {
    var concept = activeConcept();
    if (!concept) return;
    var answer = $('answerInput').value.trim();
    if (answer.split(/\s+/).length < 8) {
      $('gradeStatus').textContent = 'Write a fuller explanation first — a few sentences in your own words.';
      return;
    }
    $('gradeStatus').textContent = '';
    var btn = $('gradeBtn');
    busy(btn, true, 'Checking…');
    var passages = passagesFor(concept);
    var source = passages.map(function (p) { return p.text; }).join('\n');
    var retest = isRetest(concept);

    ai.askJSON(
      'You are a strict but kind tutor grading an explanation ONLY against the source passages. Reply ONLY with JSON.',
      'Concept: ' + concept.name + '\nSource passages:\n' + source +
      '\n\nLearner explanation:\n' + answer +
      '\n\nReturn {"score":0-100,"verdict":"strong|partial|weak","covered":["idea the learner explained well"],"missing":["specific idea from the passages the learner missed or got wrong"],"feedback":"2-3 sentences naming the biggest gap and what to re-read"}. ' +
      'Score only against the passages. Vague or copied wording is not strong.',
      function (j) {
        return j && typeof j.score === 'number' &&
          ['strong', 'partial', 'weak'].indexOf(j.verdict) >= 0;
      }
    ).then(function (r) {
      showFeedback(concept, {
        score: Math.max(0, Math.min(100, Math.round(r.json.score))),
        verdict: r.json.verdict,
        covered: (r.json.covered || []).map(String),
        missing: (r.json.missing || []).map(String),
        feedback: String(r.json.feedback || '')
      }, retest, r.engine);
    }).catch(function () {
      var g = core.gradeExplanation(answer, concept.keyPoints);
      showFeedback(concept, {
        score: g.score, verdict: g.verdict,
        covered: g.covered.map(function (x) { return x.point; }),
        missing: g.missing.map(function (x) { return x.point; }),
        feedback: g.verdict === 'strong'
          ? 'You covered the key ideas from your material. One more clean explanation on a re-test will mark this mastered.'
          : 'Compare your explanation with the missing ideas below, re-read those passages, then try the re-test question.'
      }, retest, 'grounded engine (grading)');
    }).finally(function () { busy(btn, false); });
  }

  function showFeedback(concept, result, retest, engine) {
    state.attempts[concept.id] = (state.attempts[concept.id] || 0) + 1;
    state.mastery[concept.id] = core.updateMastery(
      state.mastery[concept.id], result, retest);
    var m = state.mastery[concept.id];
    var box = $('feedbackBox');
    box.className = 'feedback ' + result.verdict;
    box.innerHTML =
      '<h3><span class="score">' + result.score + '</span> · ' +
      (result.verdict === 'strong' ? 'Strong explanation' :
       result.verdict === 'partial' ? 'Partially there' : 'Not yet — gaps found') + '</h3>' +
      '<p>' + esc(result.feedback) + '</p>' +
      (result.covered.length
        ? '<p><strong>You explained:</strong></p><ul class="covered">' +
          result.covered.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      (result.missing.length
        ? '<p><strong>Missing or shaky — from your material:</strong></p><ul class="missing">' +
          result.missing.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      '<p class="hint">Status: <strong>' + m.status + '</strong>' +
      (m.status === 'mastered'
        ? ' — two strong explanations, including a re-test. This concept is yours.'
        : ' — this concept will return with a different question. Pick it again from the map to re-test.') +
      '</p>';
    box.classList.remove('hidden');
    setEngine(engine);
    renderConcepts();
    saveProgress();
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* ---------- ask the tutor (grounded Q&A) ---------- */

  function ask() {
    var q = $('askInput').value.trim();
    if (!q) return;
    var box = $('askAnswer');
    var check = core.answerableFromMaterial(q, state.chunks);
    box.classList.remove('hidden');
    if (!check.ok) {
      box.className = 'feedback weak';
      box.innerHTML = '<h3>Not in your material</h3><p>Your material doesn\'t ' +
        'contain the answer to that, so I won\'t invent one. Add material that ' +
        'covers it, or ask about something your text discusses.</p>';
      setEngine('grounded engine (refusal)');
      return;
    }
    var passages = check.hits.map(function (h) { return h.chunk; });
    box.className = 'feedback';
    box.innerHTML = '<p>Thinking…</p>';
    ai.askJSON(
      'Answer ONLY from the passages. If they do not contain the answer, say so. Reply ONLY with JSON.',
      'Question: ' + q + '\nPassages:\n' +
      passages.map(function (p, i) { return '[' + (i + 1) + '] ' + p.text; }).join('\n') +
      '\nReturn {"answer":"answer in 2-4 sentences citing passage numbers like [1]","inMaterial":true}',
      function (j) { return j && typeof j.answer === 'string' && j.answer.length > 10; }
    ).then(function (r) {
      box.innerHTML = '<p>' + esc(r.json.answer) + '</p>' +
        passages.map(function (p, i) {
          return '<blockquote>[' + (i + 1) + '] ' + esc(p.text) + '</blockquote>';
        }).join('');
      setEngine(r.engine + ' (answer)');
    }).catch(function () {
      box.innerHTML = '<p>From your material:</p>' +
        passages.map(function (p) { return '<blockquote>' + esc(p.text) + '</blockquote>'; }).join('');
      setEngine('grounded engine (answer)');
    });
  }

  /* ---------- file upload (txt/md/pdf) ---------- */

  function handleFile(file) {
    if (!file) return;
    var isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    if (!isPdf) {
      file.text().then(function (text) {
        $('materialInput').value = text;
        buildTutor(text, file.name);
      });
      return;
    }
    $('materialStatus').textContent = 'Reading PDF…';
    loadPdfJs().then(function (pdfjs) {
      return file.arrayBuffer().then(function (buf) {
        return pdfjs.getDocument({ data: buf }).promise;
      }).then(function (doc) {
        var pages = [];
        var chain = Promise.resolve();
        for (var i = 1; i <= Math.min(doc.numPages, 40); i++) {
          (function (pageNo) {
            chain = chain.then(function () {
              return doc.getPage(pageNo).then(function (page) {
                return page.getTextContent();
              }).then(function (tc) {
                pages.push(tc.items.map(function (it) { return it.str; }).join(' '));
              });
            });
          })(i);
        }
        return chain.then(function () { return pages.join('\n\n'); });
      });
    }).then(function (text) {
      $('materialInput').value = text;
      buildTutor(text, file.name);
    }).catch(function () {
      $('materialStatus').textContent =
        'Could not read that PDF in the browser — paste its text instead.';
    });
  }

  var pdfJsPromise = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfJsPromise) {
      pdfJsPromise = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
        s.onload = function () {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc =
            'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          resolve(window.pdfjsLib);
        };
        s.onerror = reject;
        document.head.appendChild(s);
      });
    }
    return pdfJsPromise;
  }

  /* ---------- wiring ---------- */

  $('buildBtn').addEventListener('click', function () {
    buildTutor($('materialInput').value, 'your pasted material');
  });
  $('sampleBtn').addEventListener('click', function () {
    $('materialInput').value = window.FLSample.text;
    buildTutor(window.FLSample.text, 'the sample (' + window.FLSample.title + ')');
  });
  $('fileInput').addEventListener('change', function (e) { handleFile(e.target.files[0]); });
  $('gradeBtn').addEventListener('click', grade);
  $('flagBtn').addEventListener('click', function () {
    var concept = activeConcept();
    if (!concept) return;
    state.flagged++;
    showQuestion(concept);
    $('gradeStatus').textContent = 'Flagged — here is a different question.';
  });
  $('askBtn').addEventListener('click', ask);
  $('askInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') ask(); });

  var dialog = $('settingsDialog');
  $('settingsBtn').addEventListener('click', function () {
    var s = ai.loadSettings();
    $('geminiKey').value = s.geminiKey || '';
    $('groqKey').value = s.groqKey || '';
    dialog.showModal();
  });
  $('saveSettings').addEventListener('click', function () {
    ai.saveSettings({
      geminiKey: $('geminiKey').value.trim(),
      groqKey: $('groqKey').value.trim()
    });
    dialog.close();
    setEngine('settings saved');
  });
  $('closeSettings').addEventListener('click', function () { dialog.close(); });

  /* Restore a previous session (material + mastery) if present. */
  var saved = loadProgress();
  if (saved && saved.material) {
    state.mastery = saved.mastery || {};
    state.attempts = saved.attempts || {};
    $('materialInput').value = saved.material;
    buildTutor(saved.material, 'your saved material');
  }
})();
