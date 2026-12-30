// Consistency checks for the item, set and spell data.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/load');

const ctx = load();
const { gear, enchant, sets, spells, buffs } = ctx.data;
const WEAPONTYPE = ctx.run('WEAPONTYPE');
const none = (problems, msg) => assert.equal(problems.length, 0, `${msg}:\n  ${problems.join('\n  ')}`);

// Proc rates that differ per hand upstream; the correct value is unconfirmed.
const UNCONFIRMED = new Set([17075, 19019]); // Vis'kag, Thunderfury

function duplicates(items) {
    const seen = new Map(), out = [];
    for (const i of items) {
        if (seen.has(i.id)) out.push(`${i.id}: ${seen.get(i.id)} / ${i.name}`);
        seen.set(i.id, i.name);
    }
    return out;
}

test('item ids are unique within each gear slot', () => {
    none(Object.keys(gear).flatMap(slot => duplicates(gear[slot]).map(d => `${slot} ${d}`)), 'duplicate ids');
});

test('enchant and buff ids are unique', () => {
    none([...Object.keys(enchant).flatMap(slot => duplicates(enchant[slot]).map(d => `${slot} ${d}`)), ...duplicates(buffs)], 'duplicate ids');
});

test('copies of an item in paired slots are identical', () => {
    const problems = [];
    for (const [a, b] of [['finger1', 'finger2'], ['trinket1', 'trinket2'], ['mainhand', 'offhand']]) {
        for (const x of gear[a]) {
            const y = gear[b].find(i => i.id == x.id);
            if (!y) {
                if (a != 'mainhand') problems.push(`${x.name} is in ${a} but not ${b}`);
                continue;
            }
            if (UNCONFIRMED.has(x.id)) continue;
            for (const key of new Set([...Object.keys(x), ...Object.keys(y)]))
                if (JSON.stringify(x[key]) !== JSON.stringify(y[key]))
                    problems.push(`${x.name} (${x.id}) ${key}: ${a}=${JSON.stringify(x[key])} ${b}=${JSON.stringify(y[key])}`);
        }
        if (a != 'mainhand')
            for (const y of gear[b]) if (!gear[a].some(i => i.id == y.id)) problems.push(`${y.name} is in ${b} but not ${a}`);
    }
    none(problems, 'mismatched copies');
});

test('stats are numbers and weapons are valid', () => {
    const problems = [];
    for (const slot in gear) for (const i of gear[slot]) {
        for (const key of ['id', 'str', 'agi', 'ap', 'crit', 'hit', 'arp', 'haste', 'speed', 'mindmg', 'maxdmg'])
            if (key in i && !Number.isFinite(i[key])) problems.push(`${slot} ${i.name} ${key}=${i[key]}`);
        if (['mainhand', 'offhand', 'twohand'].includes(slot) && i.type != 'Shield') {
            if (!(i.speed > 0) || !(i.mindmg <= i.maxdmg)) problems.push(`${slot} ${i.name} has bad speed or damage`);
            if (!i.type || WEAPONTYPE[i.type.replace(' ', '').toUpperCase()] === undefined) problems.push(`${slot} ${i.name} has unknown type ${i.type}`);
        }
        if (i.proc && i.proc.spell && !ctx.defined(i.proc.spell)) problems.push(`${slot} ${i.name} uses missing proc class ${i.proc.spell}`);
    }
    none(problems, 'bad item data');
});

test('sets reference items and procs that exist', () => {
    const ids = new Set(Object.values(gear).flat().map(i => i.id));
    const problems = [];
    for (const s of sets) {
        for (const id of s.items) if (!ids.has(id)) problems.push(`${s.name}: no item ${id}`);
        for (const b of s.bonus) if (b.stats.procspell && !ctx.defined(b.stats.procspell)) problems.push(`${s.name}: no class ${b.stats.procspell}`);
    }
    none(problems, 'bad sets');
});

test('every spell has a class', () => {
    none(spells.filter(s => !ctx.defined(s.classname)).map(s => `${s.name}: ${s.classname}`), 'missing classes');
});
