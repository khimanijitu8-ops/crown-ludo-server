const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

// Exact calculation logic extracted directly from RoyalPlayerProfileScreen.tsx
function computeProfileStats(profile) {
  const totalMatches = profile.totalMatches ?? 0;
  const matchesWon = profile.matchesWon ?? 0;
  const winRate = totalMatches > 0
    ? Math.round((matchesWon / totalMatches) * 100)
    : 0;

  return { totalMatches, matchesWon, winRate };
}

describe('BUG-04: Initial Player Statistics Regression Suite', () => {
  test('BUG04-01: 0 matches, 0 wins -> 0 matches, 0 wins, 0% win rate', () => {
    const stats = computeProfileStats({ totalMatches: 0, matchesWon: 0 });
    assert.equal(stats.totalMatches, 0, 'Total matches must be 0, never mock default (256)');
    assert.equal(stats.matchesWon, 0, 'Matches won must be 0, never mock default (173)');
    assert.equal(stats.winRate, 0, 'Win rate must be 0%, never mock default (67%)');
  });

  test('BUG04-02: 10 matches, 5 wins -> 50% win rate', () => {
    const stats = computeProfileStats({ totalMatches: 10, matchesWon: 5 });
    assert.equal(stats.totalMatches, 10);
    assert.equal(stats.matchesWon, 5);
    assert.equal(stats.winRate, 50);
  });

  test('BUG04-03: 100 matches, 68 wins -> 68% win rate', () => {
    const stats = computeProfileStats({ totalMatches: 100, matchesWon: 68 });
    assert.equal(stats.totalMatches, 100);
    assert.equal(stats.matchesWon, 68);
    assert.equal(stats.winRate, 68);
  });

  test('BUG04-04: 1 match, 1 win -> 100% win rate', () => {
    const stats = computeProfileStats({ totalMatches: 1, matchesWon: 1 });
    assert.equal(stats.totalMatches, 1);
    assert.equal(stats.matchesWon, 1);
    assert.equal(stats.winRate, 100);
  });

  test('BUG04-05: 1 match, 0 wins -> 0% win rate', () => {
    const stats = computeProfileStats({ totalMatches: 1, matchesWon: 0 });
    assert.equal(stats.totalMatches, 1);
    assert.equal(stats.matchesWon, 0);
    assert.equal(stats.winRate, 0);
  });

  test('BUG04-06: Missing matches field -> Safe fallback to 0 matches, 0 wins, 0%', () => {
    const stats = computeProfileStats({});
    assert.equal(stats.totalMatches, 0);
    assert.equal(stats.matchesWon, 0);
    assert.equal(stats.winRate, 0);
  });

  test('BUG04-07: Null matches field -> Safe fallback to 0 matches, 0 wins, 0%', () => {
    const stats = computeProfileStats({ totalMatches: null, matchesWon: null });
    assert.equal(stats.totalMatches, 0);
    assert.equal(stats.matchesWon, 0);
    assert.equal(stats.winRate, 0);
  });

  test('BUG04-08: Missing wins field -> Safe fallback to 0 wins and 0% win rate', () => {
    const stats = computeProfileStats({ totalMatches: 5 });
    assert.equal(stats.totalMatches, 5);
    assert.equal(stats.matchesWon, 0);
    assert.equal(stats.winRate, 0);
  });

  test('BUG04-09: Zero matches with previously populated mock defaults -> Display actual zero values', () => {
    // Simulates a scenario where user profile has explicit zero counts
    const newPlayerProfile = {
      name: 'New Monarch',
      totalMatches: 0,
      matchesWon: 0,
      xp: 0,
      level: 1,
    };
    const stats = computeProfileStats(newPlayerProfile);
    assert.equal(stats.totalMatches, 0);
    assert.equal(stats.matchesWon, 0);
    assert.equal(stats.winRate, 0);
    assert.notEqual(stats.totalMatches, 256, 'Regression: 256 mock matches detected!');
    assert.notEqual(stats.matchesWon, 173, 'Regression: 173 mock wins detected!');
    assert.notEqual(stats.winRate, 67, 'Regression: 67% mock win rate detected!');
  });
});
