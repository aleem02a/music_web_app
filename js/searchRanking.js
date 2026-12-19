/* Shared search scoring for the browser and Node. */
(function (root, factory) {
  const ranking = factory();
  if (typeof module === 'object' && module.exports) module.exports = ranking;
  else root.SearchRanking = ranking;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Keep marks used by non-Latin scripts while folding Latin accents.
  const normalize = value => String(value || '').normalize('NFKD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  const words = value => normalize(value).split(' ').filter(Boolean);

  // Bounded edit distance includes adjacent letter swaps.
  const distance = (a, b, limit = 2) => {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    const rows = [Array.from({ length: b.length + 1 }, (_, i) => i)];
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(row[j - 1] + 1, rows[i - 1][j] + 1,
          rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
          row[j] = Math.min(row[j], rows[i - 2][j - 2] + 1);
      }
      rows.push(row);
    }
    return rows[a.length][b.length];
  };

  const tokenMatch = (query, word) => {
    if (query === word) return 1;
    if (word.startsWith(query)) return .82;
    const limit = query.length >= 7 ? 2 : query.length >= 3 ? 1 : 0;
    if (!limit) return 0;
    const edits = distance(query, word, limit);
    return edits <= limit ? (edits === 1 ? .62 : .43) : 0;
  };

  const relevance = (query, title, detail = '') => {
    const q = normalize(query), t = normalize(title), d = normalize(detail);
    if (!q || !t) return 0;
    if (q === t) return 250;
    const qw = words(q), tw = words(t), dw = words(d);
    let score = t.startsWith(q) ? 55 : t.includes(q) ? 36 : 0;
    if (q === d) score += 32;
    let matched = 0;
    for (const token of qw) {
      const titleMatch = Math.max(0, ...tw.map(word => tokenMatch(token, word)));
      const detailMatch = Math.max(0, ...dw.map(word => tokenMatch(token, word)));
      const best = Math.max(titleMatch * 18, detailMatch * 10);
      if (best) matched++;
      score += best;
    }
    if (matched === qw.length) score += 24;
    else score *= (matched / qw.length) ** 2;
    return score;
  };

  const artistKeys = artist => String(artist || '').split(/\s*,\s*|\s+&\s+/).map(normalize).filter(Boolean);
  const matchesAll = (query, title, detail = '') => {
    const candidates = words(title).concat(words(detail));
    const terms = words(query);
    return terms.length > 0 && terms.every(term => candidates.some(word => tokenMatch(term, word) > 0));
  };
  const profile = (liked = [], played = [], searched = []) => {
    const artists = new Map(), languages = new Map(), ids = new Map();
    const add = (map, key, weight) => { if (key) map.set(key, (map.get(key) || 0) + weight); };
    const seed = (track, weight) => {
      if (!track) return;
      artistKeys(track.artist).forEach(key => add(artists, key, weight));
      add(languages, normalize(track.language), weight);
      add(ids, track.id, weight);
    };
    liked.slice(0, 100).forEach(t => seed(t, 3));
    played.slice(0, 20).forEach((t, i) => seed(t, Math.max(.5, 2 - i * .075)));
    searched.slice(0, 20).forEach((t, i) => seed(t, Math.max(.2, .8 - i * .025)));
    return { artists, languages, ids };
  };

  const preferenceBoost = (track, context = {}) => {
    const prefs = context.preferences || {};
    let boost = 0;
    if (prefs.language && normalize(track.language) === normalize(prefs.language)) boost += 5;
    if (prefs.personalized === false || !context.profile) return boost;
    const p = context.profile;
    const artistWeight = Math.max(0, ...artistKeys(track.artist).map(key => p.artists.get(key) || 0));
    boost += Math.min(8, Math.log1p(artistWeight) * 2.5);
    boost += Math.min(2, Math.log1p(p.languages.get(normalize(track.language)) || 0));
    if (p.ids.has(track.id)) boost += 2;
    return boost;
  };

  const recordingTitle = title => normalize(String(title || '').replace(/\s*[\[(]\s*from\b[^\])]*[\])]\s*$/i, ''));
  const sameRecording = (a, b) => {
    if (!a.duration || !b.duration || Math.abs(a.duration - b.duration) > 3) return false;
    if (recordingTitle(a.title) !== recordingTitle(b.title)) return false;
    const aa = artistKeys(a.artist), bb = artistKeys(b.artist);
    const overlap = aa.filter(artist => bb.includes(artist)).length;
    return overlap > 0 && overlap / Math.max(aa.length, bb.length) >= .66;
  };
  const versionTerms = ['live', 'remix', 'karaoke', 'cover', 'instrumental', 'acoustic',
    'slowed', 'reverb', 'sped up', '8d', 'remastered', 'tribute', 'mashup'];
  const versionPenalty = (title, query) => {
    const titleWords = ' ' + normalize(title) + ' ';
    const queryWords = ' ' + normalize(query) + ' ';
    return versionTerms.reduce((penalty, term) => {
      const phrase = ' ' + term + ' ';
      return penalty + (titleWords.includes(phrase) && !queryWords.includes(phrase) ? 12 : 0);
    }, 0);
  };
  const rankTracks = (items, query, context = {}) => {
    const ranked = (Array.isArray(items) ? items : [])
    .map((item, index) => {
      const match = relevance(query, item.title, [item.artist, item.album].filter(Boolean).join(' '));
      // Provider order remains the tie breaker and contributes a small prior.
      const artistMatch = artistKeys(item.artist).includes(normalize(query)) ? 30 : 0;
      const popularity = Math.min(5, Math.log10(1 + Math.max(0, Number(item.popularity) || 0)) * .65);
      const score = match + artistMatch + popularity + preferenceBoost(item, context)
        - versionPenalty(item.title, query) + 2 / (index + 1);
      return { item, index, match, score };
    })
    .filter(entry => entry.match > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
      .map(entry => entry.item);
    const unique = [];
    for (const track of ranked) {
      if (!unique.some(previous => previous.id === track.id || sameRecording(previous, track))) unique.push(track);
    }
    return unique;
  };

  return { normalize, words, distance, relevance, matchesAll, profile, preferenceBoost, rankTracks };
});
