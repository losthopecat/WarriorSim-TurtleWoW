// Reading a raid straight from Chronicle's API, with a made-up raid
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const LOG = require('../js/chronicle-log');
const CHRONICLE = require('../js/chronicle');

// A tiny protobuf writer: { field number: number, string, bytes or a list of those }
const varint = n => { const out = []; let x = BigInt.asUintN(64, BigInt(n)); do { out.push(Number(x & 127n) | (x > 127n ? 128 : 0)); x >>= 7n; } while (x); return Buffer.from(out); };
const sized = b => Buffer.concat([varint(b.length), b]);
const message = fields => Buffer.concat(Object.entries(fields).flatMap(([n, v]) => [v].flat().map(x =>
    typeof x == 'number' ? Buffer.concat([varint(n << 3), varint(x)]) : Buffer.concat([varint(n << 3 | 2), sized(Buffer.from(x))]))));
const frame = (encounter, first, events) => {
    const body = Buffer.concat(events.map(sized));
    return Buffer.concat([sized(Buffer.from(encounter)), varint(first), varint(events.length), varint(body.length), body]);
};

const START = Date.parse('2026-01-01T00:00:00Z');
const instance = {
    name: 'Test Raid', names_by_entry: { 7: 'Add' },
    players: { '0xA1': { name: 'Wárrior', class: 'WARRIOR' }, '0xB2': { name: 'Mage', class: 'MAGE' } },
    units: { '0xC3': { name: 'Boss', entry: 5 }, '0xD4': { entry: 7 } },
    encounters: [
        { id: 'wipe', name: 'Boss', boss: true, kill_type: 'wipe', start_time: '2025-12-31T23:00:00Z', end_time: '2025-12-31T23:01:00Z' },
        { id: 'kill', name: 'Boss', boss: true, kill_type: 'clean', start_time: '2026-01-01T00:00:00.500Z', end_time: '2026-01-01T00:00:10.500Z', hostiles: [{ id: '0xC3', boss: true }, { id: '0xD4', boss: false }] },
    ],
};
const hit = (offset, caster, target, amount, flags) => message({ 1: message({ 2: offset }), 3: caster, 4: 'Auto Attack', 5: target, 6: flags, 7: amount, 99: 'new field' });
const streams = {
    damage: frame('kill', START, [
        hit(1500, '0xa1', '0xC3', 300, 0x2 | 0x400000), hit(2500, '0xA1', '0xD4', 200, 0x4 | 0x1),
        hit(2600, '0xA1', '0xB2', 999, 0x2), hit(2700, '0xB2', '0xC3', 5000, 0x2), hit(3000, '0xA1', '0xC3', -1, 0x2), hit(3500, '0xC3', '0xA1', 700, 0x2), hit(3600, '0xC3', '0xB2', 800, 0x2),
    ]),
    combatant_info: frame('kill', START, [message({ 2: '0xA1', 3: 'x', 5: 'Orc', 8: [message({ 1: 19372, 2: 1506 }), message({})], 9: message({ 2: ['12', '3', ''] }) })]),
    aura: frame('kill', START, [
        message({ 2: '0xC3', 4: 5, 6: 1, 7: message({ 1: 11597, 2: 'Sunder Armor' }) }),
        message({ 2: '0xB2', 6: 1, 7: message({ 1: 1 }) }), message({ 2: '0xA1', 6: 2, 8: 1, 7: message({ 1: 2458 }) }),
    ]),
    spell_go: null,
};

test('events are decoded, named and timed from the pull', () => {
    const log = LOG.build(instance, streams);
    assert.deepEqual(log.warriors, ['Wárrior']);
    assert.deepEqual(log.damage.map(e => [e.t, e.caster, e.target, e.amount, e.hit]), [
        [1, 'Wárrior', 'Boss', 300, ['Hit', 'MainHand']], [2, 'Wárrior', 'Add', 200, ['OffHand', 'Crit']],
        [2.1, 'Wárrior', 'Mage', 999, ['Hit']], [2.5, 'Wárrior', 'Boss', -1, ['Hit']],
    ]);
    assert.deepEqual(log.taken, [{ encounter_id: 'kill', t: 3, target: 'Wárrior', sourceName: 'Auto Attack', amount: 700 }]);
    assert.deepEqual(log.combatant_info[0].gear, [{ itemId: 19372, enchantId: 1506 }, {}]);
    assert.deepEqual([log.combatant_info[0].name, log.combatant_info[0].talents.trees], ['Wárrior', ['12', '3', '']]);
    assert.deepEqual(log.aura.map(e => [e.target, e.state, e.currentAmount, e.spellData.id, e.isBuff]),
        [['Boss', 'StateAdded', 5, 11597, undefined], ['Wárrior', 'StateRemoved', undefined, 2458, true]]);
});

test('the fight list has kills only, with damage to the boss while anyone could attack it', () => {
    assert.deepEqual(LOG.build(instance, streams).bosses, { kill: { names: ['Boss'], phases: [[1, 2.5]] } });
    assert.deepEqual(CHRONICLE.fights(LOG.build(instance, streams)), [{ boss: 'Boss', warriors: [{ name: 'Wárrior', dps: 299 / 1.5 }] }]);
});

test('damaged or empty logs give a clear error', () => {
    assert.throws(() => LOG.build(instance, { ...streams, damage: streams.damage.subarray(0, 60) }), /damaged/);
    assert.throws(() => LOG.build(instance, { ...streams, damage: null }), /no damage/);
    assert.throws(() => LOG.build({ ...instance, players: {} }, streams), /no warriors/);
});

test('raid links', () => {
    for (const ok of ['https://octo.chronicleclassic.com/instances/bXfnuYsU4g?tab=1', ' octo.chronicleclassic.com/instances/bXfnuYsU4g/x ', 'bXfnuYsU4g'])
        assert.equal(LOG.parseUrl(ok), 'bXfnuYsU4g');
    assert.throws(() => LOG.parseUrl('https://turtle.chronicleclassic.com/instances/bXfnuYsU4g'), /Only logs from octo/);
    for (const bad of ['', 'hi', 'https://evil.com/instances/bXfnuYsU4g', 'https://octo.chronicleclassic.com.evil.com/instances/bXfnuYsU4g']) assert.throws(() => LOG.parseUrl(bad), /raid link/);
});

test('download: zipped streams, missing streams and errors', async t => {
    const answer = (status, body) => new Response(body, { status, headers: { 'Retry-After': '0.001' } });
    let limited = 1;
    t.mock.method(globalThis, 'fetch', async url => {
        const name = url.split('/events/')[1];
        if (!name) return answer(200, JSON.stringify(instance));
        if (name == 'damage' && limited-- > 0) return answer(429);
        return streams[name] ? answer(200, zlib.gzipSync(streams[name])) : answer(404);
    });
    const said = [];
    const log = await LOG.download('bXfnuYsU4g', text => said.push(text));
    assert.equal(log.damage.length, 4);
    assert.deepEqual(log.spell_go, []);
    assert.ok(said.length >= 5);
    globalThis.fetch.mock.mockImplementation(async () => answer(404));
    await assert.rejects(LOG.download('bXfnuYsU4g'), /doesn't have this raid/);
    globalThis.fetch.mock.mockImplementation(async () => { throw new TypeError('x'); });
    await assert.rejects(LOG.download('bXfnuYsU4g'), /Couldn't reach/);
});
