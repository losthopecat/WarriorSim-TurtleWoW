// Builds js/data/fights_octo.js: what the top 100 warriors on Octo do on each boss.
//   node tools/fight-models.js download [folder]   gets the leaderboards and every log on them (about 3 GB, 80 minutes; carries on where it stopped)
//   node tools/fight-models.js build [folder] [new|facts|log,log,...]   makes the models from them. new: reads only logs added since the last build;
//      facts: reads everything again but keeps the simulated share of perfect play, much faster; a list: reads just those again
// Run it once in a while, not often: Chronicle is a community site. Delete the folder to start fresh.
const fs = require('fs');
const path = require('path');
const LOG = require('../js/chronicle-log');

const API = `${LOG.SITE}/api/external/v1`;
const RAIDS = {
    'Molten Core': ['Incindis', 'Lucifron', 'Magmadar', 'Garr', 'Baron Geddon', 'Shazzrah', 'Sulfuron Harbinger', 'Golemagg the Incinerator',
        'Basalthar & Smoldaris', 'Sorcerer-Thane Thaurissan', 'Ragnaros'],
    'Blackwing Lair': ['Razorgore the Untamed', 'Vaelastrasz the Corrupt', 'Broodlord Lashlayer', 'Firemaw', 'Ezzel Darkbrewer', 'Ebonroc',
        'Flamegor', 'Chromaggus', 'Nefarian'],
};
const LOGS_PER_BOSS = 100; // all of them; fewer is quicker
const PAUSE = 1300; // ms between requests; Chronicle allows about 60 a minute, and this leaves some for Compare Log

const wait = ms => new Promise(done => setTimeout(done, ms));
const fileName = boss => boss.replace(/\W+/g, '_');

// Gets a URL once and keeps it on disk
async function cached(file, url) {
    if (fs.existsSync(file)) return;
    const started = Date.now();
    const response = await LOG.get(url, true);
    const body = response ? Buffer.from(await response.arrayBuffer()) : Buffer.alloc(0); // empty: this log doesn't have it
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.part', body);
    fs.renameSync(file + '.part', file);
    await wait(Math.max(0, PAUSE - (Date.now() - started)));
}

function leaderboard(folder, boss) {
    const data = JSON.parse(fs.readFileSync(path.join(folder, 'leaderboards', fileName(boss) + '.json'), 'utf8'));
    return (Array.isArray(data) ? data : Object.values(data).find(Array.isArray)).map((entry, i) => ({ ...entry, rank: i + 1 }));
}

// The fewest logs that together have enough kills of every boss: most logs have several bosses and warriors from the top 100
function sample(boards) {
    const bosses = {}, need = {};
    for (const boss in boards) {
        need[boss] = Math.min(LOGS_PER_BOSS, new Set(boards[boss].map(e => e.log_hashed_slug)).size);
        for (const e of boards[boss]) (bosses[e.log_hashed_slug] = bosses[e.log_hashed_slug] || new Set()).add(boss);
    }
    const picked = [], left = new Set(Object.keys(bosses).sort());
    const gain = slug => [...bosses[slug]].filter(b => need[b] > 0).length;
    while (Object.values(need).some(n => n > 0)) {
        const slug = [...left].reduce((a, b) => gain(b) > gain(a) ? b : a);
        left.delete(slug);
        picked.push(slug);
        for (const b of bosses[slug]) need[b]--;
    }
    return picked;
}

async function download(folder) {
    const boards = {};
    for (const raid in RAIDS) for (const boss of RAIDS[raid]) {
        const query = new URLSearchParams({ class: 'WARRIOR', instance_names: raid, encounter_names: boss, limit: 100 });
        await cached(path.join(folder, 'leaderboards', fileName(boss) + '.json'), `${API}/leaderboards?${query}`);
        boards[boss] = leaderboard(folder, boss);
    }
    const slugs = sample(boards);
    console.log(`${slugs.length} logs to get`);
    for (const [i, slug] of slugs.entries()) {
        const at = path.join(folder, 'logs', slug), url = `${API}/raidlogs/instances/${slug}`;
        try {
            await cached(path.join(at, 'instance.json'), url);
            for (const stream in LOG.STREAMS) await cached(path.join(at, stream + '.pb.gz'), `${url}/events/${stream}`);
            console.log(`${i + 1}/${slugs.length}`);
        }
        catch (e) { console.log(`${i + 1}/${slugs.length} ${slug}: ${e.message}`); }
    }
}

// Everything the models need from one log: a row per top 100 kill in it
// before: kills of the last build. Their share of perfect play is kept when the sim still knows the same items
async function readKills(folder, slug, boards, before = []) {
    const { engine, readLog } = require('./compare-log');
    const { ctx, sim, run } = readKills.engine = readKills.engine || engine();
    const CHRONICLE = ctx.run('CHRONICLE');
    const log = readLog(path.join(folder, 'logs', slug));
    const kills = [];
    for (const boss in boards) for (const entry of boards[boss].filter(e => e.log_hashed_slug == slug)) {
        const kill = { boss, slug, rank: entry.rank, player: entry.player_name };
        kills.push(kill);
        try {
            const p = CHRONICLE.read(log, entry.player_name, boss, ctx.data);
            if (Math.abs(p.actual.ranked / entry.dps - 1) > 0.05) throw new Error(`DPS is ${p.actual.ranked.toFixed(0)}, the leaderboard says ${entry.dps.toFixed(0)}`);
            const used = id => p.rotation.list.some(r => r.id == id && !r.unused);
            const seconds = p.end - p.start;
            Object.assign(kill, {
                dps: p.actual.dps, length: p.length, away: 1 - p.active / p.length, execute: seconds * p.executeperc / 100 / p.length,
                armor: p.target.armor, presses: CHRONICLE.buttons(p.actual.rows) / p.active * 60, twohand: p.twohand,
                deathwish: used(12328), recklessness: used(1719), ragepotion: used(17528),
                reliable: !p.setup.unreliable && !p.warnings.some(w => /comparison is rough/.test(w)),
                fight: CHRONICLE.fightOf(p), sunders: p.sunder.used, shout: p.shout.uptime, unknown: p.setup.unknown.map(u => u.id).join(),
            });
            const old = before.find(k => k.boss == boss && k.player == kill.player && k.perfect);
            if (kill.reliable && old && (old.unknown === undefined || old.unknown == kill.unknown)) kill.perfect = old.perfect;
            else if (kill.reliable) {
                const rotation = await sim.best(p, (profile, options) => run(profile, { ...options, iterations: 250 }));
                kill.perfect = kill.dps / run(p, { rotation, iterations: 500 }).dps;
            }
        }
        catch (e) { kill.error = e.message; }
    }
    return kills;
}

const at = (list, share) => { // a point in a sorted list: 0.5 is the middle
    const sorted = list.slice().sort((a, b) => a - b), i = (sorted.length - 1) * share;
    return sorted[Math.floor(i)] + (sorted[Math.ceil(i)] - sorted[Math.floor(i)]) * (i % 1);
};
const round = (x, digits) => +x.toFixed(digits);

function model(board, kills) {
    const good = kills.filter(k => !k.error);
    const compared = good.filter(k => k.perfect);
    const range = (key, digits, list = good) => list.length ? [0.25, 0.5, 0.75].map(s => round(at(list.map(k => k[key]), s), digits)) : null;
    const share = key => round(good.filter(k => k[key]).length / good.length, 2);
    const length = range('length', 0), away = range('away', 3), execute = range('execute', 3), armor = range('armor', 0);
    // The kill to replay: the real one closest to the middle in every way
    const off = (value, [low, middle, high], least) => Math.abs(value - middle) / Math.max(high - low, least);
    const typical = good.slice();
    for (const k of typical) k.off = off(k.length, length, 5) + off(k.away, away, 0.03) + off(k.execute, execute, 0.03) + off(k.armor, armor, 200);
    typical.sort((a, b) => a.off - b.off);
    return {
        top: board.map(e => Math.round(e.dps)),
        dps: good.map(k => Math.round(k.dps)).sort((a, b) => b - a),
        kills: good.length, logs: new Set(good.map(k => k.slug)).size,
        length, away, presses: range('presses', 1), sunders: range('sunders', 0), shout: range('shout', 2), perfect: compared.length >= 5 ? range('perfect', 2, compared) : null,
        twohand: share('twohand'), deathwish: share('deathwish'), recklessness: share('recklessness'), ragepotion: share('ragepotion'),
        fight: typical.length ? typical[0].fight : null,
    };
}

// Uses half of the computer's cores
// only: 'new', 'facts' (everything but the simulations), or logs to read again, such as after adding an item; the rest comes from the last build
async function build(folder, only) {
    const { Worker } = require('worker_threads');
    const boards = {};
    for (const raid in RAIDS) for (const boss of RAIDS[raid]) boards[boss] = leaderboard(folder, boss);
    const parts = Object.keys(LOG.STREAMS).map(s => s + '.pb.gz').concat('instance.json');
    const slugs = sample(boards).filter(slug => parts.every(f => fs.existsSync(path.join(folder, 'logs', slug, f))));
    const before = only ? JSON.parse(fs.readFileSync(path.join(folder, 'kills.json'), 'utf8')) : [];
    const known = new Set(before.map(k => k.slug));
    const again = !only ? slugs : slugs.filter(slug => only == 'facts' ? true : only == 'new' ? !known.has(slug) : only.split(',').includes(slug));
    const kills = before.filter(k => !again.includes(k.slug));
    const waiting = again.slice();
    const post = (worker, slug) => worker.postMessage({ slug, before: only == 'facts' ? before.filter(k => k.slug == slug) : [] });
    let done = 0;
    await Promise.all(Array.from({ length: Math.max(1, Math.floor(require('os').cpus().length / 2)) }, () => new Promise((resolve, reject) => {
        const worker = new Worker(__filename, { workerData: { folder } });
        const next = () => waiting.length ? post(worker, waiting.shift()) : (worker.terminate(), resolve());
        worker.on('message', list => { kills.push(...list); process.stdout.write(`\r${++done}/${again.length} logs`); next(); });
        worker.on('error', reject);
        next();
    })));
    kills.sort((a, b) => a.rank - b.rank);
    fs.writeFileSync(path.join(folder, 'kills.json'), JSON.stringify(kills));
    const models = {};
    for (const boss in boards) {
        const here = kills.filter(k => k.boss == boss);
        if (here.filter(k => !k.error).length < 5) { console.log(`\n${boss}: too few kills could be read, left out`); continue; }
        models[boss] = model(boards[boss], here);
    }
    const lines = Object.keys(models).map(boss => `    ${JSON.stringify(boss)}: ${JSON.stringify(models[boss])},`);
    fs.writeFileSync(path.join(__dirname, '../js/data/fights_octo.js'), `// Made by tools/fight-models.js from the top 100 warriors per boss on octo.chronicleclassic.com. Don't edit by hand.
// top: their DPS on Chronicle, which includes adds. dps: on the boss only, for the kills read in detail, like everything below. kills, logs: how many were read in detail. [a, b, c]: a quarter is below a, half below b, three quarters below c.
// away: share of the fight. presses: per minute on the boss. sunders: used on the boss. shout: share of the time Battle Shout was up. perfect: DPS as a share of the sim's perfect play. fight: a typical kill.
var fights_date = '${new Date().toISOString().slice(0, 10)}';
var fights = {\n${lines.join('\n')}\n};\n`);
    console.log(`\n${kills.length} kills, ${kills.filter(k => k.error).length} couldn't be read. Details in ${path.join(folder, 'kills.json')}`);
}

const threads = require('worker_threads');
if (!threads.isMainThread && threads.workerData && threads.workerData.folder) {
    const { folder } = threads.workerData, boards = {};
    for (const raid in RAIDS) for (const boss of RAIDS[raid]) boards[boss] = leaderboard(folder, boss);
    threads.parentPort.on('message', async ({ slug, before }) => {
        let kills;
        try { kills = await readKills(folder, slug, boards, before); }
        catch (e) { kills = Object.keys(boards).flatMap(boss => boards[boss].filter(x => x.log_hashed_slug == slug).map(x => ({ boss, slug, rank: x.rank, error: e.message }))); }
        threads.parentPort.postMessage(kills);
    });
}

module.exports = { RAIDS, sample, leaderboard, model };
if (require.main === module && threads.isMainThread) {
    const [job, folder = 'toplogs', only] = process.argv.slice(2);
    const jobs = { download, build };
    if (jobs[job]) jobs[job](folder, only).catch(e => { console.error(e.message); process.exitCode = 1; });
    else console.log('Usage: node tools/fight-models.js download|build [folder] [new|facts|log,log,...]');
}
