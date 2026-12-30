// Regression tests for the sim engine. Each runs against the source and the built files,
// so a forgotten "npm run dist" fails here too.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, dps } = require('./helpers/load');

const BLOOD_FURY = 20572, PERCEPTION = 20600, TRUESHOT = '19506';
const without = id => o => { o.rotation = o.rotation.filter(r => r.id != id); };
const uses = (ctx, aura) => {
    ctx.run(`globalThis.uses = []; { const a = player.auras.${aura}, use = a.use; a.use = function (...x) { uses.push(step); return use.apply(this, x); }; } sim.run();`);
    return ctx.uses;
};

for (const root of ['js', 'dist/js']) {
    test(`${root}: Blood Fury adds 2 AP per level and survives AP updates`, () => {
        const ctx = setup({ root });
        ctx.run('player.reset(0); step = 0');
        const before = ctx.player.stats.ap;
        ctx.player.auras.bloodfury.use();
        assert.equal(ctx.player.stats.ap, before + 120);
        ctx.player.updateAP();
        assert.equal(ctx.player.stats.ap, before + 120);
    });

    test(`${root}: every Blood Fury use lasts 15 sec`, () => {
        const ctx = setup({
            root, sim: { timesecsmin: 200, timesecsmax: 200 },
            edit: o => Object.assign(o.rotation.find(r => r.id == BLOOD_FURY), { timetoendactive: false, timetostart: 0, timetostartactive: true }),
        });
        assert.equal(uses(ctx, 'bloodfury').length, 2);
        assert.equal(ctx.player.auras.bloodfury.uptime, 30000);
    });

    test(`${root}: Perception gives 2% crit for 20 sec every 3 min`, () => {
        const ctx = setup({
            root, sim: { timesecsmin: 230, timesecsmax: 230 },
            edit: o => { o.race = 'Human'; without(BLOOD_FURY)(o); o.rotation.push({ id: PERCEPTION, timetoendactive: false, timetostart: 0, timetostartactive: true }); },
        });
        ctx.run('player.reset(0); step = 0');
        const before = ctx.player.crit;
        ctx.player.auras.perception.use();
        assert.ok(Math.abs(ctx.player.crit - before - 2) < 1e-9);
        ctx.player.auras.perception.uptime = 0;
        assert.equal(uses(ctx, 'perception').length, 2);
        assert.equal(ctx.player.auras.perception.uptime, 40000);
    });

    test(`${root}: Trueshot Aura is not counted twice by AP updates`, () => {
        const ctx = setup({ root, edit: o => o.buffs.push(TRUESHOT) });
        ctx.run('player.reset(0)');
        const before = ctx.player.stats.ap;
        ctx.player.updateAP();
        assert.equal(ctx.player.stats.ap, before);
    });

    test(`${root}: Two-Handed Specialization applies to polearms and staves`, () => {
        for (const type of ['Polearm', 'Staff']) {
            const build = points => {
                const ctx = setup({ root, preset: 'preset_th', edit: o => {
                    o.gear.twohand = ctx0.data.gear.twohand.find(i => i.type == type).id;
                    o.talents[0].t[9] = points;
                } });
                return ctx.player.stats['skill_' + ctx.player.mh.type];
            };
            const ctx0 = setup({ root });
            assert.equal(build(3) - build(0), 3, type);
        }
    });

    test(`${root}: Boundless Anger raises the cap for all rage gains`, () => {
        const ctx = setup({ root, preset: 'preset_th', edit: o => { o.talents[0].t[16] = 3; } });
        assert.equal(ctx.player.ragecap, 130);
        ctx.run('player.reset(110); step = 0; player.spells.bloodrage.use()');
        assert.ok(ctx.player.rage > 110 && ctx.player.rage <= 130, `rage ${ctx.player.rage}`);
    });

    test(`${root}: Battle Standard of the Broodcommander procs 3% attack and casting speed`, () => {
        for (const slot of ['trinket1', 'trinket2']) {
            const ctx = setup({ root, edit: o => { o.gear[slot] = 33149; } });
            ctx.run('player.reset(0); step = 0');
            const { haste, castspeed } = ctx.player.stats;
            const rally = ctx.player.auras.commandersrally;
            rally.use();
            assert.ok(Math.abs(ctx.player.stats.haste / haste - 1.03) < 1e-9);
            assert.ok(Math.abs(ctx.player.stats.castspeed / castspeed - 1.03) < 1e-9);
            rally.uptime = 0;
            ctx.run('for (let i = 0; i < 200; i++) sim.run()');
            assert.ok(rally.uptime > 0, 'never procs in a fight');
        }
    });

    test(`${root}: Flask of Petrified Gold raises proc chances of items by 25%, not of enchants`, () => {
        const chances = trinket => {
            const { player } = setup({ root, edit: o => { o.gear.mainhand = 18816; o.gear.trinket1 = 11815; o.gear.trinket2 = trinket; } });
            return [player.mh.proc1.chance, player.trinketproc1.chance, player.mh.proc2 && player.mh.proc2.chance];
        };
        const [weapon, justice, enchant] = chances(19406);
        assert.ok(weapon > 0 && justice > 0);
        assert.deepEqual(chances(33081), [Math.floor(weapon * 1.25), justice * 1.25, enchant]);
    });

    test(`${root}: Rend with Slam does not freeze the sim`, { timeout: 20000 }, () => {
        const ctx = setup({ root, preset: 'preset_th', edit: o => o.rotation.push({ id: 11574, priority: 10 }) });
        // Every step must be a whole ms, otherwise periodic ticks can stop time from advancing
        ctx.run(`{ const cast = player.cast; globalThis.fraction = false;
            player.cast = function (...x) { if (step % 1) { fraction = true; throw new Error('fractional step ' + step); } return cast.apply(this, x); }; }
            for (let i = 0; i < 100; i++) sim.run();`);
        assert.ok(ctx.player.auras.rend.uptime > 0);
    });

    test(`${root}: Cleave only hits a second target when there is one`, () => {
        const attacks = adjacent => {
            const ctx = setup({ root, config: { adjacent }, edit: o => { o.rotation = o.rotation.filter(r => r.id != 25286); o.rotation.push({ id: 20569, minrage: 30, minrageactive: true }); } });
            ctx.run('globalThis.extra = 0; { const a = player.attackmh; player.attackmh = function (w, adj, d) { if (adj) extra++; return a.call(this, w, adj, d); }; } for (let i = 0; i < 50; i++) sim.run();');
            assert.ok(ctx.player.spells.cleave.totaldmg > 0);
            return ctx.extra;
        };
        assert.equal(attacks(0), 0);
        assert.ok(attacks(1) > 0);
    });

    test(`${root}: Master of Arms gives polearms crit`, () => {
        const polearm = setup({ root }).data.gear.twohand.find(i => i.type == 'Polearm').id;
        const ctx = setup({ root, preset: 'preset_th', edit: o => { o.gear.twohand = polearm; o.talents[0].t[11] = 5; } });
        assert.equal(ctx.player.mh.type, ctx.run('WEAPONTYPE.POLEARM'));
        assert.equal(ctx.player.mh.crit, 5);
    });

    test(`${root}: all equipped attack procs are kept, weapon procs only once`, () => {
        const names = { head: 'Helmet of the Scarlet Avenger', neck: 'Blazefury Medallion', hands: 'Fists of the Red Dawn' };
        const { gear } = setup({ root }).data;
        const find = (slot, name) => gear[slot].find(i => i.name.startsWith(name)).id;
        const three = setup({ root, edit: o => { for (const s in names) o.gear[s] = find(s, names[s]); } });
        assert.deepEqual(Array.from(three.player.attackprocs, p => p.magicdmg), [20, 3, 60]);
        const glaive = setup({ root, preset: 'preset_th', edit: o => { o.gear.twohand = find('twohand', "Zandalar Predator's Glaive"); } });
        assert.equal(glaive.player.attackprocs.length, 0);
        assert.ok(glaive.player.mh.proc1);
    });

    test(`${root}: Slam respects the Whirlwind cooldown setting`, () => {
        const ctx = setup({ root, preset: 'preset_th', edit: o => Object.assign(o.rotation.find(r => r.id == 11605), { wwcd: 2, wwcdactive: true, maincdactive: false, swingpercentactive: false, minrageactive: false }) });
        ctx.run('player.reset(100); step = 0; player.mh.timer = 3000');
        const { slam, whirlwind } = ctx.player.spells;
        whirlwind.timer = 1000;
        assert.ok(!slam.canUse());
        whirlwind.timer = 5000;
        assert.ok(slam.canUse());
    });

    test(`${root}: nothing happens while away from the target, but cooldowns run`, () => {
        const ctx = setup({ root, sim: { timesecsmin: 60, timesecsmax: 60, pauses: [[10, 25.5], [40, 45]] } });
        ctx.run(`globalThis.acts = []; globalThis.rage = [];
            for (const f of ['attackmh', 'attackoh', 'cast']) { const old = player[f]; player[f] = function (...x) { acts.push(step); return old.apply(this, x); }; }
            for (let i = 0; i < 200; i++) sim.run();`);
        assert.ok(ctx.acts.length > 5000);
        assert.ok(!ctx.acts.some(t => (t >= 10000 && t < 25500) || (t >= 40000 && t < 45000)));
        assert.ok(ctx.acts.some(t => t >= 25500 && t < 25600), 'swings right away when back');
        // Bloodthirst comes off cooldown during the break
        ctx.run(`acts = []; player.cast = (old => function (s, ...x) { if (s === player.spells.bloodthirst) acts.push(step); return old.call(this, s, ...x); })(player.cast);
            for (let i = 0; i < 200; i++) sim.run();`);
        assert.ok(ctx.acts.filter(t => t >= 25500 && t < 28500).length > 100);
    });

    test(`${root}: damage taken gives rage, also while away from the target`, () => {
        const gained = damagetaken => {
            const ctx = setup({ root, edit: o => { o.rotation = []; }, sim: { timesecsmin: 10, timesecsmax: 10, pauses: [[0, 11]], damagetaken } });
            ctx.run('sim.run()');
            return ctx.player.rage;
        };
        const rage = gained([[2, 500], [5, 423]]) - gained([]);
        assert.ok(Math.abs(rage - 923 / setup({ root }).player.rageconversion * 2.5) < 0.01, `${rage} rage`);
    });

    test(`${root}: Arms of Thaurissan refreshes on every extra attack`, () => {
        const ctx = setup({ root, edit: o => Object.assign(o.gear, { mainhand: 58214, offhand: 11684, trinket1: 11815 }) });
        const { player } = ctx, aura = player.auras.unrelentingstrikes;
        ctx.run('player.reset(0); player.mh.proc1 = undefined; player.mh.windfury = undefined; player.attackproc1 = undefined; player.attackprocs = []; player.trinketproc2 = undefined; step = 1000');
        player.trinketproc1 = { chance: 10000, extra: 1 }; // Hand of Justice
        player.procattack(null, player.mh, 0);
        assert.equal(aura.timer, 7000);
        ctx.run('step = 4000');
        player.procattack(null, player.mh, 0);
        assert.equal(aura.timer, 10000, 'refreshed');
        ctx.run('step = 5000');
        player.trinketproc1 = undefined;
        player.procattack(null, player.mh, 0);
        assert.equal(aura.timer, 10000, 'no extra attack, no refresh');
    });

    test(`${root}: Sunder Armor stops after the number asked for, even above its 6 stacks`, () => {
        for (const globals of ['3', '10']) {
            const ctx = setup({ root, iterations: 100, edit: o => o.rotation = o.rotation.filter(r => r.id != 11597).concat({ id: 11597, globals, globalsactive: true, priority: 10, expriority: 0 }) });
            ctx.player.exposed = false; // with Expose Armor up, Sunder isn't needed and stops after one
            ctx.sim.startSync();
            const [hit, miss, dodge, crit] = ctx.player.spells.sunderarmor.data;
            assert.equal((hit + crit) / 100, +globals);
            assert.ok(ctx.player.spells.bloodthirst.data[0] > 0);
        }
    });

    test(`${root}: Sunder Armor rolls procs once, with Devastate twice`, () => {
        const ctx = setup({ root, edit: o => o.rotation = o.rotation.filter(r => r.id != 11597).concat({ id: 11597, priority: 10, expriority: 0 }) });
        ctx.run('player.reset(0); step = 1000; player.rollmeleespell = () => RESULT.HIT; globalThis.rolls = 0; player.procattack = () => { rolls++; return 0; };');
        const { player } = ctx, sunder = player.spells.sunderarmor;
        player.cast(sunder);
        assert.equal(ctx.rolls, 1);
        sunder.devastate = true;
        player.cast(sunder);
        assert.equal(ctx.rolls, 3);
    });

    test(`${root}: merging threads keeps the true min and max`, () => {
        const ctx = setup({ root });
        ctx.states = [1200, 1900, 1500].map(x => ({ status: 1, data: { iterations: 1, totaldmg: x, totalduration: 1, mindps: x, maxdps: x, sumdps: x, sumdps2: x * x, starttime: x, endtime: x } }));
        ctx.run('{ const w = Object.create(SimulationWorkerParallel.prototype); w.states = states; w.callback_finished = r => { globalThis.merged = r; }; w.update(); }');
        assert.deepEqual([ctx.merged.mindps, ctx.merged.maxdps, ctx.merged.starttime, ctx.merged.endtime], [1200, 1900, 1200, 1900]);
    });

    test(`${root}: sharpening stones stack with Windfury Totem`, () => {
        const WINDFURY = 10614, DENSE = 12404, ELEMENTAL = 18262, CONSECRATED = 23122;
        for (const [preset, slot] of [['preset_dw', 'mainhand'], ['preset_th', 'twohand']]) {
            const build = (stone, windfury = true) => setup({ root, preset, prepare: ({ enchant, buffs }) => {
                for (const b of buffs) if (b.group == 'windfury') b.active = windfury && b.id == WINDFURY;
                for (const i of enchant[slot]) if (i.temp) i.selected = i.id == stone;
            } }).player;
            const none = build();
            assert.ok(none.mh.windfury);
            assert.equal(build(DENSE).mh.bonusdmg - none.mh.bonusdmg, 8);
            assert.equal(build(DENSE).mh.bonusdmg, build(DENSE, false).mh.bonusdmg);
            assert.equal(build(ELEMENTAL).base.crit - none.base.crit, 2);
            assert.equal(build(CONSECRATED).base.ap - none.base.ap, 108);
        }
    });

    test(`${root}: presets simulate to a sane DPS`, () => {
        for (const preset of ['preset_dw', 'preset_th']) {
            const r = dps({ root, preset, iterations: 1000 });
            assert.ok(r.dps > 1500 && r.dps < 3000, `${preset}: ${r.dps}`);
        }
    });
}
