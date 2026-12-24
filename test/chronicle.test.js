const test = require('node:test');
const assert = require('node:assert/strict');
const CHRONICLE = require('../js/chronicle');
const { load } = require('./helpers/load');
const { engine } = require('../tools/compare-log');
const { sim, run } = engine();
const simulate = run, pace = p => sim.pace(p, run);

const BOSS = 'Test Boss', ME = 'Tester';
const spell = (id, name) => ({ spellData: { id, name } });

// A made-up 60 second kill: attacks from 5s to 55s, first Execute at 45s
function makeLog(edit) {
    const id = 'kill', at = { encounter: BOSS, encounter_id: id };
    const hit = (t, sourceName, amount, ...flags) => ({ ...at, t, caster: ME, target: BOSS, sourceName, amount, hit: flags });
    const gear = Array(19).fill(0).map(() => ({}));
    gear[0] = { itemId: 19372, enchantId: 1506 };
    gear[9] = { itemId: 47252, enchantId: 927 };
    gear[15] = { itemId: 58214, enchantId: 1900 };
    gear[16] = { itemId: 11684, enchantId: 1900 };
    const log = {
        encounters: [
            { id: 'earlier', name: 'Trash', boss: false, start_time: '2026-01-01T00:00:00.000Z', end_time: '2026-01-01T00:01:00.000Z' },
            { id, name: BOSS, boss: true, kill_type: 'clean', start_time: '2026-01-01T00:02:00.000Z', end_time: '2026-01-01T00:03:00.000Z' },
        ],
        damage: [],
        spell_go: [{ ...at, t: 45, caster: ME, target: BOSS, ...spell(20662, 'Execute') }],
        aura: [
            { ...at, t: 0, target: ME, state: 'StateAdded', currentAmount: 1, isBuff: true, ...spell(2458, 'Berserker Stance') },
            { ...at, t: 0, target: ME, state: 'StateAdded', currentAmount: 1, isBuff: true, ...spell(25898, 'Greater Blessing of Kings') },
        ],
        combatant_info: [
            { encounter_id: 'earlier', t: 0, name: ME, race: 'Human', gear, talents: { trees: ['352100103020000000', '05505000503122501', '0000000000000000000'] } },
            // Later snapshots are often incomplete
            { encounter_id: id, t: 0, name: ME, race: 'Human', gear: gear.map((g, i) => i == 9 ? { itemId: 47252 } : {}) },
        ],
    };
    for (let t = 5; t <= 55; t += 2) log.damage.push(hit(t, 'Auto Attack', 500, 'MainHand', 'Hit'));
    if (edit) edit(log, at, hit);
    return log;
}
const read = edit => CHRONICLE.read(makeLog(edit), ME, BOSS, load().data);

test('talent order gives the right talent in every row', () => {
    const { talents } = load().data;
    CHRONICLE.TALENTS.forEach((map, tree) => {
        assert.equal(new Set(map).size, map.length);
        const spots = map.map(i => talents[tree].t[i].y * 10 + talents[tree].t[i].x);
        assert.deepEqual(spots, spots.slice().sort((a, b) => a - b));
    });
    const names = {};
    read().setup.talents.forEach((tree, i) => tree.forEach((points, j) => { if (points) names[talents[i].t[j].n] = points; }));
    assert.deepEqual(names, {
        'Improved Heroic Strike': 3, 'Tactical Mastery': 5, 'Improved Rend': 2, 'Improved Charge': 1, 'Master Strike': 1, 'Deep Wounds': 3, 'Impale': 2,
        'Cruelty': 5, 'Dual Wield Specialization': 5, 'Improved Shouts': 5, 'Enrage': 5, 'Ravager': 3, 'Death Wish': 1, 'Improved Execute': 2,
        'Improved Berserker Rage': 2, 'Flurry': 5, 'Bloodthirst': 1,
    });
});

test('every translated enchant and buff exists in the sim', () => {
    const { enchant, buffs } = load().data;
    const enchants = new Set(Object.values(enchant).flat().map(e => e.id));
    for (const id of Object.values(CHRONICLE.ENCHANTS).flat()) assert.ok(enchants.has(id), `enchant ${id}`);
    for (const id of Object.values(CHRONICLE.BUFFS)) assert.ok(buffs.some(b => b.id == id), `buff ${id}`);
});

test('gear and enchants missing from the last snapshot come from earlier ones', () => {
    const { setup, warnings } = read();
    assert.deepEqual(setup.gear, { head: 19372, hands: 47252, mainhand: 58214, offhand: 11684 });
    assert.deepEqual(setup.enchant, { head: [11645], hands: [20013], mainhand: [20034], offhand: [20034] });
    assert.deepEqual(warnings.filter(w => !/Armor of/.test(w)), []);
});

test('unknown gear is reported, not silently dropped', () => {
    const { warnings } = read(log => { log.combatant_info[0].gear[1] = { itemId: 999999999, enchantId: 987654 }; });
    assert.match(warnings.join(' '), /Item 999999999 \(neck\)/);
    assert.match(warnings.join(' '), /Enchant 987654 on neck/);
});

test('missing weapons and lots of missing gear are called out', () => {
    assert.throws(() => read(log => { log.combatant_info[0].gear[15] = { itemId: 999999999 }; }), /main hand weapon \(item 999999999\)/);
    assert.equal(read().setup.unreliable, false);
    assert.equal(read(log => [1, 2, 4].forEach(i => { log.combatant_info[0].gear[i] = { itemId: 999999990 + i }; })).setup.unreliable, true);
});

test('fight times: late start, long pauses and the Execute phase', () => {
    const p = read();
    assert.deepEqual([p.length, p.start, p.end, p.paused, p.active, p.executeperc], [60, 5, 55, 0, 50, 20]);
    const paused = read(log => { log.damage = log.damage.filter(e => e.t < 20 || e.t > 30); });
    // Last hit at 19s, next at 31s: away from 20.25s, which is 15.25s after the first attack
    assert.deepEqual(paused.pauses, [[15.25, 26]]);
    assert.equal(paused.active, 50 - 10.75);
});

test('an Execute on an add does not start the Execute phase', () => {
    const p = read((log, at) => log.spell_go.push({ ...at, t: 10, caster: ME, target: 'Add', ...spell(20662, 'Execute') }));
    assert.equal(p.executeperc, 20);
});

test('armor debuffs: stacks, an amount left after "removed", and Expose instead of Sunder', () => {
    const debuff = (id, name, list) => (log, at) => list.forEach(([t, state, currentAmount]) =>
        log.aura.push({ ...at, t, target: BOSS, state, currentAmount, ...spell(id, name) }));
    const left = (...edits) => read((log, at) => edits.forEach(e => e(log, at))).target.armorLeft(4000);
    const sunder = debuff(11597, 'Sunder Armor', [[0, 'StateAdded', 5]]);
    assert.equal(left(), 4000);
    assert.equal(left(sunder), 1750);
    assert.equal(left(debuff(11597, 'Sunder Armor', [[0, 'StateAdded', 5], [30, 'StateRemoved']])), 2875);
    assert.equal(left(sunder, debuff(11198, 'Expose Armor', [[0, 'StateAdded', 1], [1, 'StateRemoved', 1]])), 1450);
});

test('without logged talents, abilities come from what they used', () => {
    const has = edit => read((log, at) => { delete log.combatant_info[0].talents; if (edit) edit(log, at); }).rotation.list.some(r => r.id == 23894);
    assert.ok(!has());
    assert.ok(has((log, at) => log.spell_go.push({ ...at, t: 9, caster: ME, ...spell(23894, 'Bloodthirst') })));
});

test('two-handers without logged talents get the standard 20/31/0 build', () => {
    const p = read(log => { const s = log.combatant_info[0]; delete s.talents; s.gear[15] = { itemId: 33903 }; });
    const sum = tree => tree.reduce((a, b) => a + b, 0);
    assert.equal(p.setup.talents.map(sum).join('/'), '20/31/0');
    assert.match(p.warnings.join(' '), /20\/31\/0/);
});

test('boss armor follows the debuffs over time', () => {
    const p = read((log, at) => [[0, 2], [25, 5]].forEach(([t, currentAmount]) =>
        log.aura.push({ ...at, t, target: BOSS, state: 'StateAdded', currentAmount, ...spell(11597, 'Sunder Armor') })));
    assert.deepEqual(p.target.armorChanges(4211), [[0, 3311], [20, 1961]]);
    const r = simulate(p, { iterations: 20 });
    assert.equal(r.player.target.basearmorbuffed, 1961);
});

test("own trinket isn't counted twice", () => {
    const rally = (log, at) => log.aura.push({ ...at, t: 0, target: ME, state: 'StateAdded', currentAmount: 1, ...spell(52974, "Commander's Rally") });
    assert.equal(Math.round(read(rally).buffs.haste), 3);
    assert.equal(read((log, at) => { rally(log, at); log.combatant_info[0].gear[12] = { itemId: 33149 }; }).buffs.haste, 0);
});

test('slower play gives fewer presses, and pace finds it again', async () => {
    const p = read();
    const fast = simulate(p, { iterations: 400 }), slow = simulate(p, { iterations: 400, reaction: 1500 });
    assert.ok(CHRONICLE.buttons(slow.rows) < CHRONICLE.buttons(fast.rows) && slow.dps < fast.dps);
    p.actual.rows = slow.rows;
    const found = await pace(p);
    assert.ok(found > 1100 && found < 1900, `found ${found}`);
    p.actual.rows = { Bloodthirst: { count: 1000 } };
    assert.equal(await pace(p), 0);
});

test('boss armor comes from the boss that was hit hardest', () => {
    const at = name => read(log => log.damage.forEach(e => { e.target = name; }));
    assert.equal(at('Lucifron').target.basearmor, 3402);
    assert.equal(at('Smoldaris').target.basearmor, 4511);
    const unknown = read(log => log.damage.forEach((e, i) => { if (i % 2) e.target = 'Add'; }));
    assert.equal(unknown.target.basearmor, CHRONICLE.DEFAULT_ARMOR);
    assert.match(unknown.warnings.join(' '), /isn't known.*Only 50% of the damage/);
});

test('damage to other players is not counted', () => {
    const p = read((log, at, hit) => { log.players = ['Friend']; log.damage.push({ ...hit(20, 'Explosion', 9999, 'Hit'), target: 'Friend' }); });
    assert.equal(p.actual.damage, 26 * 500);
});

test('only the boss phase counts', () => {
    const phases = [[20, 30], [45, 55]];
    const p = read((log, at, hit) => {
        log.bosses = { kill: { names: [BOSS], phases } };
        log.damage.push({ ...hit(25, 'Whirlwind', 9999, 'Hit'), target: 'Add' });
    });
    // Attacks every 2s from 5s: 21-29 and 45-55
    assert.deepEqual([p.length, p.start, p.end, p.actual.damage, p.actual.dps], [20, 21, 55, 11 * 500, 275]);
    assert.deepEqual(p.pauses, [[9.25, 24]]);
    assert.ok(p.active <= p.length);
    const wish = t => read((log, at) => { log.bosses = { kill: { names: [BOSS], phases } }; log.spell_go.push({ ...at, t, caster: ME, ...spell(12328, 'Death Wish') }); }).rotation;
    assert.ok(!wish(5).list.some(r => r.id == 12328), 'spent on the adds, so on cooldown');
    assert.equal(wish(17).list.find(r => r.id == 12328).unused, false, 'pressed just before the boss phase');
    assert.throws(() => read(log => { log.encounters[1].name = 'Majordomo Executus'; }), /No kill/);
});

test('Chronicle\'s own DPS uses its rules', () => {
    const phase = read(log => { log.encounters[1].ranking_window = { basis: 'phase', start_offset_ms: 20000, end_offset_ms: 60000 }; });
    assert.equal(phase.actual.ranked, 18 * 500 / 40);
    const whelp = read((log, at, hit) => log.damage.push({ ...hit(20, 'Whirlwind', 9999, 'Hit'), target: 'Corrupted Red Whelp' }));
    assert.equal(whelp.actual.ranked, (26 * 500 + 9999) / 60, 'other bosses count their adds');
    const log = makeLog((log, at, hit) => log.damage.push({ ...hit(20, 'Whirlwind', 9999, 'Hit'), target: 'Corrupted Red Whelp' }));
    log.encounters[1].name = 'Broodlord Lashlayer';
    assert.equal(CHRONICLE.ranked(log, log.encounters[1], ME), 26 * 500 / 60);
});

test('a warrior in another fight keeps their own gear and buffs', () => {
    const p = read(), other = read((log, at) => { log.encounters[1].end_time = '2026-01-01T00:02:58.000Z'; log.aura.push({ ...at, t: 0, target: BOSS, state: 'StateAdded', currentAmount: 5, ...spell(11597, 'Sunder Armor') }); });
    const moved = CHRONICLE.inFight(p, JSON.parse(JSON.stringify(CHRONICLE.fightOf(other))));
    assert.deepEqual([moved.length, moved.target.armor, moved.setup, moved.buffs.ids], [58, other.target.armor, p.setup, p.buffs.ids]);
    assert.ok(simulate(moved, { iterations: 200 }).dps > simulate(p, { iterations: 200 }).dps);
});

test('misses, immunes and cooldowns are read correctly', () => {
    const p = read((log, at, hit) => {
        log.damage.push(hit(6, 'Whirlwind', 0, 'Immune'), hit(6, 'Whirlwind', 700, 'Crit'), hit(7, 'Auto Attack', 0, 'MainHand', 'Miss'));
        log.spell_go.push({ ...at, t: 6, caster: ME, ...spell(1680, 'Whirlwind') });
    });
    assert.deepEqual(p.actual.rows.Whirlwind, { damage: 700, count: 1, miss: 0, dodge: 0, crit: 1, glance: 0 });
    assert.equal(p.actual.rows['Main hand'].miss, 1);
    assert.equal(p.actual.damage, 26 * 500 + 700);
    const wish = edit => read(edit).rotation.list.some(r => r.id == 12328);
    assert.ok(wish());
    assert.ok(!wish(log => log.spell_go.push({ encounter_id: 'earlier', t: 30, caster: ME, ...spell(12328, 'Death Wish') })), 'used 90 seconds before the pull');
});

test('the sim runs with the logged setup, and outside effects change the result', () => {
    const plain = read();
    const r = simulate(plain, { iterations: 300 });
    assert.equal(r.player.race, 'Human');
    assert.equal(r.player.talents.flurry > 0, true);
    assert.ok(r.dps > 100 && r.low < r.high);
    const table = Object.values(r.rows).reduce((a, row) => a + row.damage, 0);
    assert.ok(Math.abs(table / (r.dps * plain.length) - 1) < 0.02, 'the ability table adds up to the total');
    const helped = read((log, at) => log.aura.push({ ...at, t: 0, target: ME, state: 'StateAdded', currentAmount: 3, ...spell(52755, 'Blaze of Glory') }));
    assert.equal(Math.round(helped.buffs.haste), 15);
    assert.ok(simulate(helped, { iterations: 300 }).dps > r.dps * 1.05);
});

test('what to fix first: an ability used too little, an unused cooldown and time away each cost DPS', async () => {
    const p = read(log => { for (const e of log.damage) if (e.t > 20 && e.t < 30) e.drop = true; log.damage = log.damage.filter(e => !e.drop); });
    assert.ok(!p.actual.rows.Execute);
    const wish = p.rotation.list.find(r => r.id == 12328);
    assert.ok(wish && wish.unused);
    const rotation = {}, perfect = run(p, { rotation, iterations: 1000 }), always = run(p, { rotation, iterations: 1000, alwaysThere: true });
    const losses = await sim.losses(p, run, rotation, { perfect, always }, 1000);
    const names = losses.map(l => l.name);
    for (const name of ['Execute', 'Death Wish', 'Time away']) assert.ok(names.includes(name), `${name} in ${names}`);
    assert.deepEqual(losses.map(l => l.dps), losses.map(l => l.dps).sort((a, b) => b - a));
    // the wait really limits the ability, also in later fights of the same run
    const some = run(p, { rotation, iterations: 300, spacing: { Bloodthirst: 25 } }).rows.Bloodthirst.count, none = run(p, { rotation, iterations: 50, spacing: { Bloodthirst: null } }).rows.Bloodthirst;
    assert.ok(some > 1 && some <= 3, `${some} Bloodthirsts`);
    assert.ok(!none || none.count == 0);
    // and other abilities go on without it
    const whirlwinds = spacing => run(p, { rotation, iterations: 300, spacing }).rows.Whirlwind.count;
    assert.ok(whirlwinds({ Bloodthirst: null }) > whirlwinds({}) * 0.9);
});

test('Combatant\'s Plate of the other faction is the same item', () => {
    const p = read(log => { for (const c of log.combatant_info) c.gear[0] = { itemId: 33404 }; });
    assert.equal(p.setup.gear.head, 33680);
    assert.equal(p.setup.unknown.length, 0);
});

test('time away counts only beyond what is usual for the top 100', async () => {
    const p = read(log => { log.damage = log.damage.filter(e => e.t < 20 || e.t > 30); });
    const share = 1 - p.active / p.length, perfect = { dps: 1000, rows: {} }, always = { dps: 1200, rows: {} };
    const away = async usual => (await sim.losses(p, () => ({ dps: 1000, rows: {} }), {}, { perfect, always }, 10, usual)).find(l => l.name == 'Time away');
    assert.equal(Math.round((await away(0)).dps), 200);
    assert.equal(Math.round((await away(share / 2)).dps), 100);
    assert.equal(await away(share + 0.01), undefined);
});

test('Sunder Armor: used, missed, not needed, and the stacks on the boss', () => {
    const p = read((log, at, hit) => {
        const cast = (t, caster) => log.spell_go.push({ ...at, t, caster, target: BOSS, ...spell(11597, 'Sunder Armor') });
        const stack = (t, currentAmount, state = 'StateAdded') => log.aura.push({ ...at, t, target: BOSS, state, currentAmount, ...spell(11597, 'Sunder Armor') });
        [6, 7, 8].forEach(t => cast(t, 'Other'));
        [9, 10, 11].forEach(t => cast(t, ME)); // the one at 10s misses
        log.damage.push(hit(10.1, 'Sunder Armor', 0, 'Miss'));
        [6, 7, 8, 9, 11].forEach((t, i) => stack(t, i + 1));
        cast(15, ME); // 4s after the last one: not needed
        cast(38, ME); // 23s after it: a good refresh
        log.spell_go.push({ ...at, t: 20, caster: ME, target: 'Add', ...spell(11597, 'Sunder Armor') });
    });
    const { used, missed, extra, raid, full, exposed } = p.sunder;
    assert.deepEqual({ used, missed, extra, raid, exposed }, { used: 5, missed: 1, extra: 1, raid: 8, exposed: 0 });
    assert.ok(Math.abs(full - 44 / 50) < 0.01, `full ${full}`); // attacks from 5s to 55s, 5 stacks from 11s
});

test('Battle Shout: uptime, and what the missing time cost', async () => {
    const shout = (t, state) => ({ encounter: BOSS, encounter_id: 'kill', t, target: ME, state, isBuff: true, ...spell(11551, 'Battle Shout') });
    const p = read(log => log.aura.push(shout(15, 'StateAdded'), shout(40, 'StateRemoved')));
    assert.ok(Math.abs(p.shout.uptime - 0.5) < 0.01 && Math.abs(p.shout.late - 10) < 0.01, JSON.stringify(p.shout));
    const perfect = run(p, { iterations: 1500 }), { shout: s, sunder } = await sim.support(p, run, {}, perfect, 1500);
    assert.ok(s.worth > 10 && Math.abs(s.lost - s.worth / 2) < s.worth * 0.02, JSON.stringify(s));
    assert.equal(sunder.cost, 0);
    assert.equal(read().shout.uptime, 0);
    // Shouted before the pull, and the log missed the buff. Pulls start 2 minutes apart
    const before = t => read(log => log.spell_go.push({ encounter: 'Trash', encounter_id: 'earlier', t, caster: ME, ...spell(11551, 'Battle Shout') })).shout;
    assert.deepEqual([before(110).uptime, before(110).casts], [1, 0]);
    assert.ok(Math.abs(before(30).uptime - 0.5) < 0.01); // gone 30s into this one
    // Another warrior only counts if they share a group
    const other = ingroup => read(log => {
        const c = t => ({ encounter: BOSS, encounter_id: 'kill', t, caster: 'Other', ...spell(11551, 'Battle Shout') });
        log.spell_go.push({ ...c(0), encounter_id: 'earlier' }, c(5));
        if (ingroup) log.aura.push({ ...shout(0, 'StateAdded'), encounter_id: 'earlier' });
    }).shout.uptime;
    assert.deepEqual([other(false), other(true)], [0, 1]);
    assert.equal(sim.supportRows(p, { shout: s, sunder }, null).find(r => r[0] == 'Battle Shout up')[1], '50%');
});

test('damage taken is read from the first to the last attack, without Bloodrage', () => {
    const hurt = (t, sourceName, target = ME) => ({ encounter_id: 'kill', t, target, sourceName, amount: 100 });
    const p = read(log => { log.taken = [hurt(2, 'Fire'), hurt(30, 'Fire'), hurt(20, 'Fire'), hurt(21, 'Bloodrage'), hurt(22, 'Fire', 'Other')]; });
    assert.deepEqual(p.taken, [[15, 100], [25, 100]]);
    assert.ok(run({ ...p, taken: Array.from({ length: 40 }, (_, i) => [i, 400]) }, { iterations: 500 }).dps > run(p, { iterations: 500 }).dps * 1.05);
});

test('an unknown item can be named by the user, also a weapon', () => {
    const { data } = load();
    const log = makeLog(log => { for (const c of log.combatant_info) { c.gear[15] = { itemId: 1999999, enchantId: 1900 }; c.gear[4] = { itemId: 1999998 }; } });
    assert.throws(() => CHRONICLE.read(log, ME, BOSS, data), /1999999/);
    assert.deepEqual(CHRONICLE.unknownItems(log, ME, data).map(u => [u.slot, u.id]), [['chest', 1999998], ['mainhand', 1999999]]);
    const p = CHRONICLE.read(log, ME, BOSS, { ...data, same: { 1999999: 33886 } });
    assert.deepEqual([p.setup.gear.mainhand, p.setup.enchant.mainhand.length, p.setup.unknown.length], [33886, 1, 1]);
    const two = data.gear.twohand[0].id, q = CHRONICLE.read(log, ME, BOSS, { ...data, same: { 1999999: two } });
    assert.deepEqual([q.twohand, q.setup.gear.twohand], [true, two]);
});
