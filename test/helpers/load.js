// Loads the sim into an isolated context without a browser.
// root is 'js' (source) or 'dist/js' (what the web page actually runs).
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILES = ['data/levelstats', 'data/gear_turtle', 'data/enchants_turtle', 'classes/player', 'classes/simulation',
    'classes/spell', 'classes/weapon', 'globals', 'data/talents_turtle', 'data/spells_turtle', 'data/buffs_turtle', 'data/presets_turtle',
    'chronicle', 'chronicle-log', 'chronicle-sim'];

function load(root = 'js') {
    const ext = root === 'js' ? '.js' : '.min.js';
    const src = FILES.map(f => fs.readFileSync(path.join(__dirname, '../..', root, f + ext), 'utf8').replace(/^\uFEFF/, '')).join('\n;\n');
    const ctx = { console, navigator: {}, window: {}, setTimeout, atob, TextDecoder, mode: 'turtle' };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(src + `
        ;this.data = { gear, enchant, sets, spells, buffs, talents };
        this.run = code => eval(code);
        this.defined = name => { try { return typeof eval(name) !== 'undefined'; } catch (e) { return false; } };`, ctx);
    return ctx;
}

// Selects a built-in preset ('preset_dw' / 'preset_th') and builds the player (ctx.player) and simulation (ctx.sim).
function setup({ root, preset = 'preset_dw', edit, iterations = 1, config = {}, sim = {}, prepare } = {}) {
    const ctx = load(root);
    const o = JSON.parse(Buffer.from(ctx.run(preset), 'base64'));
    if (edit) edit(o);
    const { gear, enchant, spells, buffs, talents } = ctx.data;
    o.talents.forEach((tree, i) => tree.t.forEach((c, j) => { talents[i].t[j].c = c; }));
    for (const b of buffs) b.active = o.buffs.some(id => id == b.id);
    for (const s of spells) {
        const r = o.rotation.find(r => r.id == s.id);
        s.active = !!r;
        if (r) Object.assign(s, r);
    }
    for (const t in gear) for (const i of gear[t]) i.selected = o.gear[t] == i.id;
    for (const t in enchant) for (const i of enchant[t]) i.selected = (o.enchant[t] || []).includes(i.id);
    if (prepare) prepare(ctx.data);
    ctx.playerConfig = {
        level: o.level, race: o.race, aqbooks: true, reactionmin: +o.reactionmin, reactionmax: +o.reactionmax,
        adjacent: +o.adjacent, mode: 'turtle', spellqueueing: false, // turtle.html has no spell queueing option
        target: { level: 63, basearmor: +o.targetbasearmor, defense: 315, resistance: 24, speed: 0, mindmg: 0, maxdmg: 0, bleedreduction: '1' },
        ...config,
    };
    ctx.simConfig = {
        timesecsmin: +o.timesecsmin, timesecsmax: +o.timesecsmax, executeperc: +o.executeperc,
        startrage: +o.startrage, iterations, batching: 10, ...sim,
    };
    ctx.onDone = report => { ctx.report = report; };
    ctx.run(`globalThis.player = new Player(undefined, undefined, undefined, playerConfig);
        globalThis.sim = new Simulation(player, onDone, null, simConfig);`);
    return ctx;
}

function dps(options) {
    const ctx = setup({ iterations: 5000, ...options });
    ctx.sim.startSync();
    const r = ctx.report, n = r.iterations;
    const variance = (r.sumdps2 - r.sumdps ** 2 / n) / (n - 1) / n;
    return { dps: r.totaldmg / r.totalduration, error: 1.96 * Math.sqrt(variance), ctx };
}

module.exports = { load, setup, dps };
