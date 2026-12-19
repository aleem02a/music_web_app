const test = require('node:test');
const assert = require('node:assert/strict');
const ranking = require('../js/searchRanking');

test('normalizes accents while preserving marks in Indian scripts', () => {
  assert.equal(ranking.normalize('Beyoncé'), 'beyonce');
  assert.equal(ranking.normalize('कहानी'), 'कहानी');
});

test('matches prefixes, transpositions and artist names', () => {
  assert.equal(ranking.distance('arijti', 'arijit'), 1);
  assert.ok(ranking.matchesAll('arijti singh', 'Tum Hi Ho', 'Arijit Singh'));
  assert.ok(ranking.matchesAll('tum hi', 'Tum Hi Ho'));
  assert.equal(ranking.matchesAll('arijti jazz', 'Tum Hi Ho', 'Arijit Singh'), false);
});

test('exact titles outrank partial titles even with preferences', () => {
  const tracks = [
    { id: 'a', title: 'Hello Again', artist: 'Favorite', language: 'hindi' },
    { id: 'b', title: 'Hello', artist: 'Other' }
  ];
  const profile = ranking.profile([tracks[0]], [], []);
  assert.equal(ranking.rankTracks(tracks, 'Hello', { profile, preferences: { language: 'hindi' } })[0].id, 'b');
});

test('personalization boosts liked artists and can be disabled', () => {
  const tracks = [
    { id: 'a', title: 'Song', artist: 'Other' },
    { id: 'b', title: 'Song', artist: 'Favorite' }
  ];
  const profile = ranking.profile([{ id: 'c', artist: 'Favorite' }], [], []);
  assert.equal(ranking.rankTracks(tracks, 'Song', { profile, preferences: { personalized: true } })[0].id, 'b');
  assert.equal(ranking.preferenceBoost(tracks[1], { profile, preferences: { personalized: false } }), 0);
});

test('removes repeated releases while keeping distinct versions', () => {
  const tracks = [
    { id: 'a', title: 'Hello', artist: 'Singer', duration: 240 },
    { id: 'b', title: 'Hello (From Film)', artist: 'Singer', duration: 241 },
    { id: 'c', title: 'Hello (Live)', artist: 'Singer', duration: 260 }
  ];
  assert.deepEqual(ranking.rankTracks(tracks, 'Hello').map(t => t.id), ['a', 'c']);
});

test('prefers original recordings unless a version is requested', () => {
  const tracks = [
    { id: 'live', title: 'Hello (Live)', artist: 'Singer', duration: 250 },
    { id: 'original', title: 'Hello', artist: 'Singer', duration: 240 }
  ];
  assert.equal(ranking.rankTracks(tracks, 'Hello')[0].id, 'original');
  assert.equal(ranking.rankTracks(tracks, 'Hello live')[0].id, 'live');
});

test('uses popularity to order equally relevant recordings', () => {
  const tracks = [
    { id: 'a', title: 'Hello', artist: 'Singer A', popularity: 1 },
    { id: 'b', title: 'Hello', artist: 'Singer B', popularity: 1000000 }
  ];
  assert.equal(ranking.rankTracks(tracks, 'Hello')[0].id, 'b');
});
