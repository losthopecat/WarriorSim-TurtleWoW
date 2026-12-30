// Compares a warrior in an exported raid log with the sim.
//   node tools/compare-log.js <log folder> <player> <boss> [fights to simulate] [root: js or dist/js]
// The folder comes from chronicle_export.py. Without a player or boss it lists what the log has.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { load } = require('../test/helpers/load');
const CHRONICLE = require('../js/chronicle');
const LOG = require('../js/chronicle-log');
const CHRONICLESIM = require('../js/chronicle-sim');

// Reads the API's own files: instance.json and <stream>.pb.gz
function readLog(folder) {
    const streams = {};
    for (const name in LOG.STREAMS) {
        const file = path.join(folder, name + '.pb.gz'), body = fs.existsSync(file) ? fs.readFileSync(file) : [];
        streams[name] = body.length ? new Uint8Array(zlib.gunzipSync(body)) : null;
    }
    return LOG.build(JSON.parse(fs.readFileSync(path.join(folder, 'instance.json'), 'utf8')), streams);
}

// The sim in its own context, and run() as CHRONICLESIM wants it
function engine(root = 'js') {
    const ctx = load(root), sim = ctx.run('CHRONICLESIM');
    return { ctx, sim, run: (profile, options) => sim.simulate(profile, options) };
}

function print(profile, { perfect, always, own, reaction, losses, support }, table, model) {
    const a = profile.actual, n = x => Math.round(x).toLocaleString('en-US');
    const line = (label, dps, note = '') => console.log(`  ${label.padEnd(32)}${n(dps).padStart(6)} DPS${note && '   ' + note}`);
    const away = profile.length - profile.active;
    console.log(`\n${profile.player} on ${profile.boss} (${profile.length.toFixed(0)}s boss phase, away from the boss for ${away.toFixed(0)}s of it)`);
    if (profile.setup.unreliable) console.log(`  DON'T TRUST THIS ONE: ${profile.setup.unknown.length} of their items aren't in the sim, so its DPS is far too low.`);
    line('Perfect play, never away', always.dps);
    line('Perfect play, same time away', perfect.dps, `usually ${n(perfect.low)} to ${n(perfect.high)}`);
    line(`Sim at ${profile.player}'s pace`, own.dps, `usually ${n(own.low)} to ${n(own.high)}` + (reaction ? `, abilities ${(reaction / 1000).toFixed(1)}s late` : ', as quick as perfect play'));
    line('Actual', a.dps, `better than ${(100 * own.beaten).toFixed(0)}% of fights at that pace, ${(100 * perfect.beaten).toFixed(0)}% of perfect ones`);
    const signed = x => (x < 0 ? '-' : '+') + n(Math.abs(x));
    console.log(`  Where it went: time away ${signed(perfect.dps - always.dps)}, speed and unused cooldowns ${signed(own.dps - perfect.dps)}, Battle Shout down ${signed(-support.shout.lost)}, luck and the rest ${signed(a.dps - own.dps + support.shout.lost)}`);
    console.log(`  Boss armor ${n(profile.target.basearmor)}, ${n(profile.target.armorLeft(profile.target.basearmor))} left on average. From others: ${profile.buffs.haste.toFixed(1)}% haste, ${profile.buffs.crit.toFixed(1)}% crit, Hemorrhage up ${(100 * profile.target.hemorrhage).toFixed(0)}%`);
    console.log(`  Damage taken: ${n(profile.taken.reduce((sum, [, amount]) => sum + amount, 0))}, which gives rage`);
    console.log(`  Button presses: ${CHRONICLE.buttons(a.rows)}, perfect play ${CHRONICLE.buttons(perfect.rows).toFixed(0)}`);

    if (losses.length) console.log('\n  What to fix first (each on its own, they overlap):');
    for (const { what, dps, why } of losses) console.log(`  ${what.padEnd(32)}${('+' + n(dps)).padStart(6)} DPS   ${why}`);

    console.log('\n  Sunder Armor and Battle Shout:');
    for (const [what, value, why] of CHRONICLESIM.supportRows(profile, support, model)) console.log(`  ${what.padEnd(32)}${value.padStart(9)}   ${why}`);

    console.log('\n  Compared with perfect play, same time away:');
    const col = (v, w) => String(v).padStart(w);
    console.log(`  ${''.padEnd(16)}${col('damage', 17)}${col('number', 13)}${col('avg hit', 15)}${col('crit', 11)}${col('miss/dodge', 13)}`);
    console.log(`  ${''.padEnd(16)}${col('log / sim', 17)}${col('log / sim', 13)}${col('log / sim', 15)}${col('log / sim', 11)}${col('log / sim', 13)}`);
    const hit = x => x === null ? '-' : n(x), pct = x => x === null ? '' : (100 * x).toFixed(0) + '%';
    for (const { name, damageOnly, log: l, sim: s } of table) {
        console.log(`  ${name.padEnd(16)}${col(`${n(l.damage)} / ${n(s.damage)}`, 17)}` + (damageOnly ? '' :
            `${col(`${n(l.count)} / ${s.count.toFixed(1)}`, 13)}${col(`${hit(l.hit)} / ${hit(s.hit)}`, 15)}` +
            `${col(`${pct(l.crit)} / ${pct(s.crit)}`, 11)}${col(`${pct(l.missed)} / ${pct(s.missed)}`, 13)}`));
    }
    for (const w of profile.rotation.notes.concat(profile.warnings)) console.log(`  * ${w}`);
}

async function main() {
    const [folder, player, boss, iterations, root] = process.argv.slice(2);
    if (!folder) return console.log('Usage: node tools/compare-log.js <log folder> <player> <boss> [fights] [js or dist/js]');
    const log = readLog(path.join(folder, 'raw'));
    if (!player || !boss) {
        for (const { boss, warriors } of CHRONICLE.fights(log)) console.log(`${boss}: ${warriors.map(w => `${w.name} ${Math.round(w.dps)}`).join(', ')}`);
        return;
    }
    const { ctx, sim, run } = engine(root);
    const profile = CHRONICLE.read(log, player, boss, ctx.data);
    const models = path.join(__dirname, '../js/data/fights_octo.js');
    const model = fs.existsSync(models) ? new Function(fs.readFileSync(models, 'utf8') + '; return fights;')()[boss] : null;
    const result = await sim.compare(profile, run, +iterations || 5000, model);
    print(profile, result, sim.table(profile, result.perfect), model);
    if (!model) return;
    const { place, last, rows } = sim.standing(profile, result.perfect, model);
    const write = (x, unit) => unit == '%' ? (100 * x).toFixed(0) + '%' : Math.round(x) + unit;
    console.log(`\n  Top 100 on this boss: ${place ? `about number ${place}` : `below it, it ends at ${last} DPS`}` + (result.typical ? `. Perfect play in a typical top 100 kill: ${Math.round(result.typical.dps)} DPS` : ''));
    for (const [what, mine, range, unit] of rows) console.log(`  ${what.padEnd(40)}${write(mine, unit).padStart(8)}   top 100: ${write(range[1], unit)}, usually ${write(range[0], unit)} to ${write(range[2], unit)}`);
}

if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { readLog, engine };
