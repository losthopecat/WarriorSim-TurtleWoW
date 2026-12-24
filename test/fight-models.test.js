// The top 100 fight models: how they are made, and that the shipped file makes sense
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { sample, model, RAIDS } = require('../tools/fight-models');
const CHRONICLESIM = require('../js/chronicle-sim');
global.CHRONICLE = require('../js/chronicle');

test('the sample covers every boss with as few logs as it can', () => {
    const board = (...slugs) => slugs.map(log_hashed_slug => ({ log_hashed_slug }));
    const picked = sample({ A: board('both', 'a1', 'a1'), B: board('both') });
    assert.deepEqual(picked.sort(), ['a1', 'both']);
});

test('the kill to replay is the one closest to the middle, and unreadable kills are left out', () => {
    const kill = (n, extra) => ({ slug: 's' + n, rank: n, length: 40 + n, away: 0.1, execute: 0.15, armor: 1000, presses: 30, dps: 500 + n, twohand: n % 2 == 0, fight: { n }, ...extra });
    const kills = [1, 2, 3, 4, 5].map(n => kill(n)).concat({ slug: 'x', rank: 6, error: 'broken' });
    const m = model([{ dps: 900.4 }, { dps: 800 }], kills);
    assert.deepEqual([m.top, m.kills, m.length, m.fight, m.perfect], [[900, 800], 5, [42, 43, 44], { n: 3 }, null]);
});

test('place in the top 100', () => {
    const m = { top: [900, 800, 700], dps: [850, 750], length: [1, 2, 3], away: [0, 0, 0], presses: [1, 2, 3], perfect: null };
    const place = dps => CHRONICLESIM.standing({ length: 60, active: 60, actual: { dps: 800, ranked: dps, rows: {} } }, { dps: 1000 }, m).place;
    assert.deepEqual([950, 850, 700, 600].map(place), [1, 2, 3, null]);
});

test('the shipped models are complete and plausible', () => {
    const file = path.join(__dirname, '../js/data/fights_octo.js');
    const models = new Function(fs.readFileSync(file, 'utf8') + '; return fights;')();
    for (const boss of Object.values(RAIDS).flat()) {
        const m = models[boss];
        assert.ok(m, `no model of ${boss}`);
        assert.equal(m.top.length, 100, boss);
        assert.deepEqual(m.top, m.top.slice().sort((a, b) => b - a), boss);
        assert.ok(m.kills >= 10 && m.logs >= 8, `${boss}: only ${m.kills} kills in ${m.logs} logs`);
        for (const key of ['length', 'away', 'presses']) assert.ok(m[key][0] <= m[key][1] && m[key][1] <= m[key][2], `${boss} ${key}`);
        assert.ok(m.away[2] < 0.7 && m.presses[1] > 10 && m.presses[1] < 70, boss);
        if (!m.fight) continue;
        const f = m.fight;
        assert.ok(f.end > f.start && f.target.armor >= 0 && f.target.armor <= 5000 && f.executeperc >= 0 && f.executeperc <= 100, boss);
        for (const [from, to] of f.pauses) assert.ok(from >= 0 && to > from && to <= f.end - f.start + 0.2, boss);
    }
});
