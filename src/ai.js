/* Model client with a provider fallback chain.
   1. User's own free key (Gemini or Groq) if they added one in Settings —
      stored only in localStorage, sent only to that provider.
   2. Pollinations free text API (no key; quota is per visitor IP).
   Every call is time-boxed and JSON-validated by the caller; on any
   failure the app falls back to the deterministic engine in core.js
   and says so in the UI. */
(function (global) {
  'use strict';

  var SETTINGS_KEY = 'feynman-loop-settings';

  function loadSettings() {
    try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; }
    catch (e) { return {}; }
  }
  function saveSettings(s) {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (e) {}
  }

  function fetchWithTimeout(url, options, ms) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, ms || 30000);
    options = options || {};
    options.signal = ctrl.signal;
    return fetch(url, options).finally(function () { clearTimeout(timer); });
  }

  function parseJSONLoose(text) {
    if (!text) return null;
    var cleaned = String(text).replace(/```(?:json)?/gi, '').trim();
    try { return JSON.parse(cleaned); } catch (e) {}
    var start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(cleaned.slice(start, end + 1)); } catch (e) {}
    }
    var aStart = cleaned.indexOf('['), aEnd = cleaned.lastIndexOf(']');
    if (aStart >= 0 && aEnd > aStart) {
      try { return JSON.parse(cleaned.slice(aStart, aEnd + 1)); } catch (e) {}
    }
    return null;
  }

  function callPollinations(system, user) {
    return fetchWithTimeout('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'openai',
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ]
      })
    }, 25000).then(function (res) {
      if (!res.ok) throw new Error('pollinations ' + res.status);
      return res.json();
    }).then(function (data) {
      var text = data && data.choices && data.choices[0] &&
                 data.choices[0].message && data.choices[0].message.content;
      if (!text) throw new Error('empty model reply');
      return text;
    });
  }

  function callGemini(key, system, user) {
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
              'gemini-2.5-flash-lite:generateContent?key=' + encodeURIComponent(key);
    return fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.4 }
      })
    }, 25000).then(function (res) {
      if (!res.ok) throw new Error('gemini ' + res.status);
      return res.json();
    }).then(function (data) {
      var parts = data && data.candidates && data.candidates[0] &&
                  data.candidates[0].content && data.candidates[0].content.parts;
      var text = parts && parts.map(function (p) { return p.text || ''; }).join('');
      if (!text) throw new Error('empty model reply');
      return text;
    });
  }

  function callGroq(key, system, user) {
    return fetchWithTimeout('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        temperature: 0.4,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ]
      })
    }, 25000).then(function (res) {
      if (!res.ok) throw new Error('groq ' + res.status);
      return res.json();
    }).then(function (data) {
      var text = data && data.choices && data.choices[0] &&
                 data.choices[0].message && data.choices[0].message.content;
      if (!text) throw new Error('empty model reply');
      return text;
    });
  }

  /* Returns { json, engine } or throws if every provider failed.
     validate(json) must return true for the reply to be accepted;
     one retry with a stricter instruction is attempted per provider. */
  function askJSON(system, user, validate) {
    var settings = loadSettings();
    var providers = [];
    if (settings.geminiKey) {
      providers.push({ name: 'Gemini (your key)', fn: function (s, u) {
        return callGemini(settings.geminiKey, s, u); } });
    }
    if (settings.groqKey) {
      providers.push({ name: 'Groq (your key)', fn: function (s, u) {
        return callGroq(settings.groqKey, s, u); } });
    }
    providers.push({ name: 'Hosted model', fn: callPollinations });

    var chain = Promise.reject(new Error('start'));
    providers.forEach(function (p) {
      chain = chain.catch(function () {
        return attempt(p, system, user, validate).catch(function (err) {
          /* Retry once only when the model replied but JSON was invalid;
             network/quota failures fall through fast to the next engine. */
          if (!err || err.message !== 'invalid model JSON') throw err;
          return attempt(p, system + ' Reply with ONLY valid JSON, no prose, no code fences.',
                         user, validate);
        });
      });
    });
    return chain;
  }

  function attempt(provider, system, user, validate) {
    return provider.fn(system, user).then(function (text) {
      var json = parseJSONLoose(text);
      if (!json || (validate && !validate(json))) {
        throw new Error('invalid model JSON');
      }
      return { json: json, engine: provider.name };
    });
  }

  global.FLAI = {
    askJSON: askJSON,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    parseJSONLoose: parseJSONLoose
  };
})(window);
