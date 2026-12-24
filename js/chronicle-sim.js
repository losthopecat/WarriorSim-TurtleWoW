// Runs the sim with the setup CHRONICLE.read() found in a raid log, and compares the two.
// Used by the Compare Log page (through compare-worker.js) and tools/compare-log.js.
var CHRONICLESIM = {

    // Reaction time of perfect play and the slowest pace that is tried, in ms
    PERFECT: 125,
    SLOWEST: 4000,

    // Simulates one setup. Needs the sim's own globals (gear, spells, Player, ...).
    // reaction: how long abilities wait, in ms. usedOnly: leave out cooldowns the warrior didn't use. alwaysThere: on the boss from pull to kill.
    // without: leave out this spell id. extra: rules for more spells. spacing: { ability: least seconds between two uses }, null for never.
    simulate: function (profile, { iterations = 5000, rotation = {}, reaction, usedOnly, alwaysThere, without, extra = [], spacing = {} } = {}) {
        const { setup, target } = profile;
        const seconds = alwaysThere ? profile.length : profile.end - profile.start;
        const execute = (profile.end - profile.start) * profile.executeperc / 100;
        const base = JSON.parse(atob(profile.twohand ? preset_th : preset_dw));

        (setup.talents || base.talents.map(tree => tree.t)).forEach((tree, i) => tree.forEach((points, j) => { talents[i].t[j].c = points; }));
        for (const slot in gear) for (const item of gear[slot]) item.selected = setup.gear[slot] == item.id;
        for (const slot in enchant) for (const item of enchant[slot]) item.selected = (setup.enchant[slot] || []).includes(item.id);
        // Settings of earlier runs must not leak into this one
        this.spells = this.spells || JSON.stringify(spells);
        const fresh = JSON.parse(this.spells);
        spells.forEach((spell, i) => {
            for (const key in spell) delete spell[key];
            const rule = profile.rotation.list.concat(extra).find(r => r.id == fresh[i].id && r.id != without && !(usedOnly && r.unused));
            Object.assign(spell, fresh[i], { active: !!rule }, rule, rule && rotation[rule.id]);
        });
        const active = profile.buffs.ids.concat(target.giftOfArthas ? [11371] : []);
        for (const buff of buffs) buff.active = active.some(id => id == buff.id);
        // Outside effects that come and go, spread evenly over the fight
        buffs.push({ id: 'log', name: 'From the log', active: true, haste: profile.buffs.haste, crit: profile.buffs.crit, dmgmod: target.hemorrhage * 2 });

        let player, sim, report;
        try {
            player = new Player(undefined, undefined, undefined, {
                level: base.level, race: profile.race, aqbooks: true, adjacent: 0, mode: 'turtle', spellqueueing: false,
                reactionmin: reaction ? Math.round(reaction * 0.5) : +base.reactionmin,
                reactionmax: reaction ? Math.round(reaction * 1.5) : +base.reactionmax,
                target: { level: 63, basearmor: target.armor, defense: 315, resistance: 24, speed: 0, mindmg: 0, maxdmg: 0, bleedreduction: '1' },
            });
            if (target.faerie) player.faeriefire = true;
            for (const name in spacing) this.space(player.spells[this.key(name)], spacing[name]);
            sim = new Simulation(player, r => { report = r; }, null, {
                timesecsmin: seconds, timesecsmax: seconds, executeperc: 100 * execute / seconds, startrage: 0, iterations, batching: 10,
                pauses: alwaysThere ? [] : profile.pauses,
                armorchanges: alwaysThere ? [] : target.armorOverTime,
                damagetaken: profile.taken,
            });
            sim.startSync();
        }
        finally { buffs.pop(); }

        // DPS over the whole fight, as Chronicle counts it
        const scale = seconds / profile.length;
        const spread = [];
        sim.spread.forEach((count, dps) => spread.push({ dps: dps * scale, count }));
        const below = share => { let c = 0; for (const s of spread) { c += s.count; if (c >= iterations * share) return s.dps; } };
        const beaten = spread.filter(s => s.dps < profile.actual.dps).reduce((a, s) => a + s.count, 0) / iterations;
        return { dps: report.totaldmg / iterations / profile.length, low: below(0.05), high: below(0.95), beaten, rows: CHRONICLE.simulated(player, iterations), player };
    },

    // An ability's name in player.spells
    key: name => name.toLowerCase().replace(/ /g, ''),

    // Makes a spell wait at least this long between two uses
    space: function (spell, seconds) {
        if (!spell) return;
        const use = spell.use, canUse = spell.canUse;
        let last = null;
        // Rules like "Whirlwind while Bloodthirst is on cooldown" look at the timer, so it has to show the wait
        if (seconds === null && spell.cooldown) Object.defineProperty(spell, 'timer', { get: () => 1e6, set: () => {} });
        spell.use = function (...args) {
            last = step;
            const result = use.apply(this, args);
            if (this.cooldown) this.timer = Math.max(this.timer, Math.round(1000 * seconds));
            return result;
        };
        spell.canUse = function () {
            if (seconds === null) return false;
            if (last !== null && step < last) last = null; // a new fight
            return (last === null || step - last >= 1000 * seconds) && canUse.call(this);
        };
    },

    // The functions below take run(profile, options), which gives simulate()'s result or a promise of it.

    // "Perfect play": the best of a few sensible ways to spend rage
    best: async function (profile, run) {
        const tries = [];
        for (const minrage of profile.twohand ? [50, 80] : [30, 50])
            for (const exmacro of [false, true])
                for (const expriority of [9, 7]) // Bloodthirst before or after Execute
                    tries.push({ 25286: { minrage, exmacro }, 23894: { expriority } });
        const pick = async list => {
            const results = await Promise.all(list.map(rotation => run(profile, { rotation, iterations: 1000 })));
            return list[results.reduce((top, r, i) => r.dps > results[top].dps ? i : top, 0)];
        };
        const spending = await pick(tries);
        // Big cooldowns: at the end of the fight, or just before the Execute phase
        const execute = (profile.end - profile.start) * profile.executeperc / 100;
        const early = { 1719: { timetoend: Math.ceil(execute) + 2 }, 12328: { timetoend: Math.max(31, Math.ceil(execute) + 4) } };
        return pick([spending, { ...spending, ...early }]);
    },

    // The delay per ability (ms) at which the sim presses as many buttons as the warrior did.
    // Gives 0 when they were at least as fast as perfect play.
    pace: async function (profile, run, rotation) {
        const wanted = CHRONICLE.buttons(profile.actual.rows);
        const pressed = async reaction => CHRONICLE.buttons((await run(profile, { rotation, usedOnly: true, reaction, iterations: 400 })).rows);
        if (wanted >= await pressed(this.PERFECT)) return 0;
        let low = this.PERFECT, high = this.SLOWEST;
        while (high - low > 40) {
            const mid = (low + high) / 2;
            if (await pressed(mid) > wanted) low = mid;
            else high = mid;
        }
        return Math.round((low + high) / 2);
    },

    // What to fix first: DPS lost to one thing at a time, with everything else played perfectly, biggest first.
    // usualAway: share of the fight the top 100 are away from the boss. Only more than that counts; the fight itself forces the rest.
    // They overlap, so they don't add up to the whole difference. Small ones are left out: they could be chance.
    COOLDOWNS: { 12328: 'Death Wish', 20572: 'Blood Fury' },
    RAGE_POTION: { id: 17528, timetoend: 20, timetoendactive: true, crusaders: 0 },
    losses: async function (profile, start, rotation, { perfect, always, support }, iterations = 2000, usualAway = 0) {
        const run = async (...options) => start(...options);
        const { rows } = profile.actual, times = x => x == 1 ? 'once' : `${x} times`;
        const jobs = CHRONICLE.BUTTONS.filter(name => perfect.rows[name] && perfect.rows[name].count >= 1).map(async name => {
            const count = r => r.rows[name] ? r.rows[name].count : 0;
            const used = rows[name] ? rows[name].count : 0, best = perfect.rows[name].count;
            if (used > best - 1 || used > best * 0.93) return null;
            let spacing = null;
            if (used) { // find the wait that gives as many uses as in the log
                let low = 0, high = profile.end - profile.start;
                for (let i = 0; i < 8; i++) {
                    spacing = (low + high) / 2;
                    const off = count(await run(profile, { rotation, iterations: 250, spacing: { [name]: spacing } })) - used;
                    if (Math.abs(off) < 0.15) break;
                    if (off > 0) low = spacing;
                    else high = spacing;
                }
            }
            const { dps } = await run(profile, { rotation, iterations, spacing: { [name]: spacing } });
            return { what: `Use ${name} more`, name, dps: perfect.dps - dps, why: `used ${times(used)}, perfect play ${best.toFixed(best < 10 ? 1 : 0)}` };
        });
        for (const { id, unused } of profile.rotation.list) if (unused && this.COOLDOWNS[id])
            jobs.push(run(profile, { rotation, iterations, without: id }).then(r =>
                ({ what: `Use ${this.COOLDOWNS[id]}`, name: this.COOLDOWNS[id], dps: perfect.dps - r.dps, why: 'it was ready but not used' })));
        if (!profile.rotation.list.some(r => r.id == this.RAGE_POTION.id))
            jobs.push(run(profile, { rotation, iterations, extra: [this.RAGE_POTION] }).then(r =>
                ({ what: 'Drink a Mighty Rage Potion', name: 'Mighty Rage Potion', dps: r.dps - perfect.dps, why: 'none used on this kill' })));
        const { used, extra } = profile.sunder;
        if (support && extra) jobs.push({ what: 'Skip unneeded Sunders', name: 'Sunder Armor', dps: support.sunder.cost * extra / used, why: `${extra} of ${used} came when 5 stacks had over 10 seconds left` });
        if (support) jobs.push({ what: 'Keep Battle Shout up', name: 'Battle Shout', dps: support.shout.lost, why: `up ${(100 * profile.shout.uptime).toFixed(0)}% of the time; it helps the whole group` });
        const away = profile.length - profile.active, usual = usualAway * profile.length;
        if (away - usual >= 1) jobs.push({
            what: 'Stay on the boss', name: 'Time away', dps: (always.dps - perfect.dps) * (away - usual) / away,
            why: `away for ${away.toFixed(0)} of ${profile.length.toFixed(0)} seconds` + (usual ? `, a top 100 warrior for about ${usual.toFixed(0)}` : ''),
        });
        return (await Promise.all(jobs)).filter(x => x && x.dps >= 0.01 * perfect.dps).sort((a, b) => b.dps - a.dps);
    },

    // What Battle Shout and Sunder Armor meant for the warrior's own DPS. The sim's perfect play has the shout up all the time.
    // worth: DPS from having it up all the time. lost: from the time it was down. cost: DPS given up by sundering.
    support: async function (profile, run, rotation, perfect, iterations = 2000) {
        const without = async id => (await run(profile, { rotation, iterations, without: id })).dps;
        const [noshout, nosunder] = await Promise.all([without(25289), profile.sunder.used ? without(11597) : perfect.dps]);
        const worth = Math.max(perfect.dps - noshout, 0);
        return { shout: { worth, lost: worth * (1 - profile.shout.uptime) }, sunder: { cost: Math.max(nosunder - perfect.dps, 0) } };
    },

    // One boss of the whole raid table
    overview: async function (profile, start, iterations = 1000, usualAway) {
        const run = (profile, options) => start(profile, { ...options, iterations: Math.min(options.iterations, iterations) });
        const rotation = await this.best(profile, run);
        const [perfect, always] = await Promise.all([run(profile, { rotation, iterations }), run(profile, { rotation, iterations, alwaysThere: true })]);
        const support = await this.support(profile, run, rotation, perfect, iterations);
        return { perfect, always, support, losses: await this.losses(profile, run, rotation, { perfect, always, support }, iterations, usualAway) };
    },

    // model: the boss in the fight models. Its typical kill is to see what the same warrior could do there
    compare: async function (profile, run, iterations = 5000, model) {
        const rotation = await this.best(profile, run);
        const own = async () => {
            const reaction = await this.pace(profile, run, rotation);
            return { reaction, own: await run(profile, { rotation, iterations, usedOnly: true, reaction: reaction || undefined }) };
        };
        const [perfect, always, paced] = await Promise.all([
            run(profile, { rotation, iterations }),
            run(profile, { rotation, iterations, alwaysThere: true }),
            own(),
        ]);
        const support = await this.support(profile, run, rotation, perfect);
        const result = { perfect, always, ...paced, support, losses: await this.losses(profile, run, rotation, { perfect, always, support }, 2000, model && model.away[1]) };
        if (model && model.fight) {
            const moved = CHRONICLE.inFight(profile, model.fight);
            result.typical = await run(moved, { rotation: await this.best(moved, run), iterations });
        }
        return result;
    },

    // The middle of a sorted list
    middle: (list, share = 0.5) => list[Math.round((list.length - 1) * share)],

    // How a warrior did next to the top 100 of a boss (an entry of js/data/fights_octo.js).
    // beaten: how many of the kills in the model had less DPS on the boss. place: on Chronicle's own list, or null when below it.
    // rows: [what, this warrior, [quarter, half, three quarters] of the top 100, unit].
    standing: function (profile, perfect, model) {
        const { dps, rows, ranked } = profile.actual, middle = share => this.middle(model.dps, share);
        const list = [
            ['DPS', dps, [middle(0.75), middle(0.5), middle(0.25)], ''],
            ['Boss phase', profile.length, model.length, 's'],
            ['Time away from the boss', profile.length ? 1 - profile.active / profile.length : 0, model.away, '%'],
            ['Button presses per minute on the boss', CHRONICLE.buttons(rows) / profile.active * 60, model.presses, ''],
        ];
        if (model.perfect) list.push(["Share of the sim's perfect play", dps / perfect.dps, model.perfect, '%']);
        const place = model.top.filter(top => top > ranked).length + 1;
        return { beaten: model.dps.filter(top => top < dps).length, place: place <= model.top.length ? place : null, last: model.top[model.top.length - 1], rows: list };
    },

    // Rows about Sunder Armor and Battle Shout: [what, value, explanation]
    supportRows: function (profile, { shout, sunder }, model) {
        const { used, missed, extra, raid, fullAfter, full, exposed } = profile.sunder, s = profile.shout;
        const share = x => (100 * x).toFixed(0) + '%', n = x => Math.round(x).toLocaleString('en-US'), minus = x => (Math.round(x) ? '-' + n(x) : '0') + ' DPS';
        const top = (key, write) => model && model[key] ? `top 100: ${write(model[key][1])}, usually ${write(model[key][0])} to ${write(model[key][2])}` : '';
        const join = (...parts) => parts.filter(Boolean).join('; ');
        const rows = [['Sunders on the boss', String(used), join(`${raid} by all warriors`, missed && `${missed} missed or dodged`, top('sunders', x => Math.round(x)))]];
        if (extra) rows.push(['Sunders that weren\'t needed', String(extra), 'the boss already had 5 stacks with more than 10 seconds left; fine for a tank who needs threat']);
        rows.push(exposed > 0.5 ? ['Full armor debuff on the boss', share(full), 'mostly from Expose Armor']
            : ['5 stacks on the boss', share(full), fullAfter === null ? 'never reached' : `reached after ${n(fullAfter)} seconds; a team effort`]);
        if (used) rows.push(['Cost of sundering', minus(sunder.cost), 'own DPS given up; the whole raid gains from it']);
        rows.push(['Battle Shout up', share(s.uptime), join(`own casts and groupmates' count; cast ${s.casts == 1 ? 'once' : s.casts + ' times'}`, s.late >= 1 && `missing for the first ${n(s.late)} seconds`, top('shout', share))]);
        rows.push(['Lost without Battle Shout', minus(shout.lost), `up all the time it is worth ${n(shout.worth)} DPS here`]);
        return rows;
    },

    // The ability table: what the log and the sim have per ability, biggest first
    table: function (profile, result) {
        const log = profile.actual.rows, sim = result.rows;
        const numbers = row => {
            const r = row || CHRONICLE.emptyRow(), landed = r.count - r.miss - r.dodge;
            const share = n => r.count ? n / r.count : null;
            return { damage: r.damage, count: r.count, hit: landed > 0.5 ? r.damage / landed : null, crit: share(r.crit), missed: share(r.miss + r.dodge) };
        };
        return [...new Set([...Object.keys(log), ...Object.keys(sim)])]
            .map(name => ({ name, damageOnly: name == 'Deep Wounds' || name == 'Procs', log: numbers(log[name]), sim: numbers(sim[name]) }))
            .filter(row => row.log.damage >= 1 || row.sim.damage >= 1)
            .sort((a, b) => b.sim.damage - a.sim.damage);
    },
};

if (typeof module !== 'undefined') module.exports = CHRONICLESIM;
