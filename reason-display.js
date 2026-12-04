'use strict';

function gsaParseGradingReason(reason) {
  const text = String(reason || '').trim();
  if (!text) return [];
  const marker = /(r\d+(?:\.\d+)?)\s*:\s*/gi;
  const matches = [...text.matchAll(marker)];
  if (!matches.length || matches[0].index !== 0) return null;
  return matches.map((match, index) => {
    const phraseStart = match.index + match[0].length;
    const phraseEnd = index + 1 < matches.length ? matches[index + 1].index : text.length;
    return {
      ref: match[1].toLowerCase(),
      phrase: text.slice(phraseStart, phraseEnd).trim().replace(/;\s*$/, ''),
    };
  });
}
