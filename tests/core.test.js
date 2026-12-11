'use strict';
const test = require('node:test');
const assert = require('node:assert');
const core = require('../src/core.js');

const MATERIAL = `
# Photosynthesis
Photosynthesis is the process by which green plants convert sunlight, water
and carbon dioxide into glucose and oxygen. The glucose stores chemical
energy that the plant uses for growth, while oxygen is released into the air.

## Light-dependent reactions
In the light-dependent reactions, chlorophyll in the chloroplast absorbs
sunlight and splits water molecules, releasing oxygen. This stage produces
ATP and NADPH, the energy carriers used in the next stage.

## The Calvin cycle
The Calvin cycle uses ATP and NADPH to fix carbon dioxide into glucose.
It does not need light directly, but it depends on the products of the
light-dependent reactions, so it slows down in prolonged darkness.

## Limiting factors
The rate of photosynthesis is limited by light intensity, carbon dioxide
concentration and temperature. Whichever factor is in shortest supply sets
the overall rate, even if the other factors are plentiful.
`;

test('chunkMaterial keeps citations traceable to sections', () => {
  const chunks = core.chunkMaterial(MATERIAL);
  assert.ok(chunks.length >= 4);
  assert.ok(chunks.some(c => c.section === 'The Calvin cycle'));
});

test('extractConcepts builds a concept map from headings', () => {
  const { concepts } = core.extractConcepts(MATERIAL);
  const names = concepts.map(c => c.name);
  assert.ok(names.includes('Light-dependent reactions'));
  assert.ok(names.includes('The Calvin cycle'));
  concepts.forEach(c => assert.ok(c.keyPoints.length > 0));
});

test('extractConcepts falls back to term clusters without headings', () => {
  const plain = MATERIAL.replace(/^#.*$/gm, '');
  const { concepts } = core.extractConcepts(plain);
  assert.ok(concepts.length >= 3);
});

test('gradeExplanation rewards a complete explanation', () => {
  const { concepts } = core.extractConcepts(MATERIAL);
  const calvin = concepts.find(c => c.name === 'The Calvin cycle');
  const answer = 'The Calvin cycle uses ATP and NADPH to fix carbon dioxide ' +
    'into glucose. It does not need light directly but depends on the ' +
    'products of the light-dependent reactions, so it slows in darkness.';
  const grade = core.gradeExplanation(answer, calvin.keyPoints);
  assert.strictEqual(grade.verdict, 'strong');
  assert.ok(grade.score >= 80);
});

test('gradeExplanation names the gaps in a vague explanation', () => {
  const { concepts } = core.extractConcepts(MATERIAL);
  const calvin = concepts.find(c => c.name === 'The Calvin cycle');
  const grade = core.gradeExplanation('It is something plants do with sugar.', calvin.keyPoints);
  assert.strictEqual(grade.verdict, 'weak');
  assert.ok(grade.missing.length > 0);
});

test('one strong answer never marks a concept mastered', () => {
  const strong = { score: 95, verdict: 'strong' };
  let r = core.updateMastery(null, strong, false);
  assert.notStrictEqual(r.status, 'mastered');
  r = core.updateMastery(r, strong, true);
  assert.strictEqual(r.status, 'mastered');
});

test('weak concepts stay due for re-test with a different question', () => {
  const r = core.updateMastery(null, { score: 20, verdict: 'weak' }, false);
  assert.strictEqual(r.status, 'weak');
  assert.strictEqual(r.dueRetest, true);
  assert.notStrictEqual(
    core.questionFor('The Calvin cycle', 0),
    core.questionFor('The Calvin cycle', 1));
});

test('out-of-material questions are refused, in-material ones pass', () => {
  const chunks = core.chunkMaterial(MATERIAL);
  const outside = core.answerableFromMaterial(
    'What year did the French Revolution begin?', chunks);
  assert.strictEqual(outside.ok, false);
  const inside = core.answerableFromMaterial(
    'What does chlorophyll absorb?', chunks);
  assert.strictEqual(inside.ok, true);
});

test('retrieve returns the most relevant passage first', () => {
  const chunks = core.chunkMaterial(MATERIAL);
  const hits = core.retrieve('limiting factor temperature rate', chunks, 2);
  assert.ok(hits[0].chunk.text.toLowerCase().includes('limiting'));
});
