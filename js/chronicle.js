// Turns a Chronicle (chronicleclassic.com) raid log into sim settings for one warrior on one boss.
// No page or file access in here: callers pass in events and the sim's own data tables.
// Spell and enchant ids below were checked against Octo's Spell.dbc.
var CHRONICLE = {

    // Order of the talent digits in a log (row by row, left to right) as indexes into talents[tree].t.
    // Improved Demoralizing Shout (Fury 2) isn't in the game's tree.
    TALENTS: [
        [0, 4, 2, 3, 1, 5, 7, 6, 8, 9, 10, 11, 12, 16, 15, 14, 13, 17],
        [0, 1, 8, 3, 7, 5, 6, 13, 10, 4, 11, 12, 9, 16, 15, 14, 17],
    ],

    // For logs without talents: the standard 20/31/0 two-hand Fury build
    DEFAULT_TALENTS: ['352000023320000000', '05055000503110501', ''],

    // Position in the logged gear list -> sim slot. 3 is the shirt, 18 the tabard.
    SLOTS: { 0: 'head', 1: 'neck', 2: 'shoulder', 4: 'chest', 5: 'waist', 6: 'legs', 7: 'feet', 8: 'wrist', 9: 'hands',
        10: 'finger1', 11: 'finger2', 12: 'trinket1', 13: 'trinket2', 14: 'back', 15: 'mainhand', 16: 'offhand', 17: 'ranged' },

    // Items with another id. Combatant's Plate of the other faction, and transmogrified items: those get an id above 100,000
    // that belongs to one player and is in no item database. The page asks what they are, and passes the answers in data.same.
    SAME_ITEM: { 33404: 33680, 33405: 33681, 33406: 33682, 33407: 33683, 33408: 33684, 33409: 33685,
        1019266: 33886 }, // Katzie's Partisan's Longsword

    // Enchantment id in the log -> possible sim enchants (the slot decides which one)
    ENCHANTS: {
        13: [2871], 14: [7964], 25: [3594], 28: [], 34: [6043], 36: [6296], 90: [56002], 92: [56008, 61782], 107: [56056], 108: [56015],
        241: [7745, 13503], 247: [7779, 7867, 13419], 248: [7782], 250: [7788], 362: [103], 483: [7964], 803: [13898], 805: [13943],
        823: [13536], 847: [13626], 849: [13637, 13882], 856: [13661, 13887], 866: [13700], 903: [56013], 904: [13815, 13935],
        911: [13890], 927: [13939, 20013], 928: [13941, 56014], 931: [13948], 943: [13529, 13693], 963: [13937], 1250: [56011],
        1342: [56012], 1388: [56009], 1434: [56075], 1506: [11645], 1508: [11647], 1643: [12404], 1885: [20010],
        1887: [20012, 20023, 60969], 1888: [20014], 1891: [20025], 1896: [20030], 1897: [13695, 20031], 1898: [20032], 1900: [20034],
        2484: [18170], 2486: [18172], 2506: [18262], 2563: [23799], 2564: [23800, 25080], 2606: [24422], 2619: [25081], 2620: [25082],
        2621: [25084], 2646: [27837], 2682: [22636], 2717: [29483], 3016: [18329], 3017: [57156], 3038: [57157, 92005], 3051: [61781],
    },
    // Enchants that do nothing for damage: armor kit, shield spike
    NO_DAMAGE_ENCHANTS: [1843, 1704],

    // Buff in the log -> sim buff
    BUFFS: {
        2457: 2457, 71: 71, 2458: 2458,
        22888: 22888, 24425: 24425, 23768: 23768, 16609: 16609, 15366: 15366, 22817: 22817, 22818: 22818, 22820: 22820,
        24932: 17007, 9885: 9885, 21850: 9885, 19506: 19506, 20217: 20217, 25898: 20217,
        19838: 19838, 25782: 19838, 25291: 25291, 25916: 25291,
        10441: 10442, 25362: 25361, 10626: 10627, 25360: 25359, 51367: 10614,
        10667: 8410, 10669: 8412, 17538: 13452, 16323: 12451, 16329: 12460, 17038: 12820, 52792: 12820, // Blackroot Brew: same 35 attack power
        24799: 20452, 57046: 60978, 18125: 13810, 23513: 23513,
    },
    // Buffs on the player with no effect on melee damage, or that the sim works out itself from gear, talents and abilities
    IGNORED: ['Health II', 'Mana Spring', 'Resist Fire', 'Fire Resistance', 'Juju Ember', 'Fire Protection', 'Shadow Protection', 'Frost Protection',
        'Nature Protection', 'Sanctity Aura', 'Devotion Aura', 'Retribution Aura', 'Concentration Aura', 'Prayer of Fortitude', 'Power Word: Fortitude',
        'Arcane Brilliance', 'Arcane Intellect', 'Prayer of Spirit', 'Divine Spirit', 'Prayer of Shadow Protection', 'Spirit of Zanza', 'Flask of the Titans',
        'Greater Blessing of Light', 'Greater Blessing of Wisdom', 'Greater Blessing of Salvation', 'Blessing of Light', 'Blessing of Salvation',
        'Healing Way', 'Ancestral Fortitude', 'Inspiration', 'Holy Attenuation', 'Faithful', 'Thirst for Blood', 'Defensive State', 'Renew', 'Rejuvenation',
        'Regrowth', 'Thorns', 'Regeneration', 'Power Word: Shield', 'Weakened Soul', 'Greater Fire Resistance Totem', 'Stoneskin',
        'Flametongue Totem Passive', // not simulated: about 1% extra damage, nothing on bosses immune to fire
        'Exploit Vulnerability', 'Choral of Hope', 'Ghostly Swiftness', 'Mighty Rage', 'Daybreak', 'Fire Shield', 'Lifebinding', 'Scrambled Brain', 'Abolish Disease',
        'Battle Shout', 'Flurry', 'Enrage', 'Bloodrage', 'Berserker Rage', 'Death Wish', 'Recklessness', 'Execute', 'Juju Flurry', 'Blood Fury',
        'Perception', 'Berserking', 'Holy Strength', 'Windfury Totem', 'Unrelenting Strikes', 'Rage of the Mountain', 'Fury of Forgewright',
        'Sweeping Strikes', 'Hand of Justice', 'Diamond Flask', 'Earthstrike', 'Slayer\'s Crest', 'Kiss of the Spider', 'Jom Gabbar', 'Badge of the Swarmguard'],

    // Effects from other players or the boss that come and go: averaged over the fight. Percent per stack.
    OUTSIDE_HASTE: { 51394: 8, 52755: 5, 18946: 5, 52974: 3, 23060: 5 }, // Bloodlust (party part), Blaze of Glory (Vaelastrasz), The Lion Horn of Stormwind, Commander's Rally, Battle Squawk
    OUTSIDE_CRIT: { 52540: 2 }, // Tricks of the Trade
    OWN_ITEMS: { 52974: 33149 }, // the sim works these out itself when the warrior wears the item

    // Armor of each boss on Octo, before debuffs
    BOSS_ARMOR: {
        'Incindis': 4211, 'Lucifron': 3402, 'Magmadar': 4211, 'Basalthar': 4511, 'Smoldaris': 4511, 'Sorcerer-Thane Thaurissan': 4311,
        'Garr': 4211, 'Baron Geddon': 4211, 'Shazzrah': 3402, 'Sulfuron Harbinger': 4724, 'Golemagg the Incinerator': 4211,
        'Majordomo Executus': 4211, 'Ragnaros': 4211, 'Gehennas': 3402,
        'Razorgore the Untamed': 4211, 'Vaelastrasz the Corrupt': 4211, 'Broodlord Lashlayer': 4211, 'Firemaw': 4211, 'Ebonroc': 4211,
        'Flamegor': 4211, 'Chromaggus': 4211, 'Nefarian': 4211, 'Ezzel Darkbrewer': 4211,
    },
    DEFAULT_ARMOR: 4211,

    // Armor debuffs, armor per stack. Sunder and Expose don't stack with each other.
    SUNDER: { 7386: 90, 7405: 180, 8380: 270, 11596: 360, 11597: 450 },
    // Expose is the improved version (+50%): the plain one is too weak to replace five Sunders
    EXPOSE: { 11197: 2040, 11198: 2550 },
    FAERIE: { 770: 175, 778: 285, 9749: 395, 9907: 505, 16857: 175, 17390: 285, 17391: 395, 17392: 505 },
    RECKLESSNESS: { 704: 140, 7658: 290, 7659: 465, 11717: 640 },
    HEMORRHAGE: 16511,      // +2% physical damage taken
    GIFT_OF_ARTHAS: 11374,

    // Seconds without any swing or ability before the warrior counts as away from the boss.
    // In real logs dual wielders rarely pass 2.5 and two-handers (Slam holds up swings) rarely pass 4.5.
    MAX_GAP: { dualwield: 2.5, twohand: 4.5 },

    // Abilities counted as button presses, to see how quickly someone plays
    BUTTONS: ['Heroic Strike', 'Cleave', 'Bloodthirst', 'Mortal Strike', 'Whirlwind', 'Slam', 'Execute', 'Overpower', 'Master Strike', 'Hamstring'],

    spellId: e => (e.spellData || {}).id,
    spellName: e => (e.spellData || {}).name || e.spellName,

    // How the stacks of one aura changed: [{ t, stacks }]
    auraChanges: function (events) {
        return events.map(e => {
            // "Removed" with an amount means that many are still left
            const removed = e.state == 'StateRemoved' || e.transition == 'TransitionRemoved';
            return { t: e.t, stacks: e.currentAmount || (removed ? 0 : 1) };
        }).sort((a, b) => a.t - b.t);
    },

    stacksAt: function (changes, t) {
        let stacks = 0;
        for (const c of changes) if (c.t <= t) stacks = c.stacks;
        return stacks;
    },

    // Average of fn(time) between start and end
    average: function (start, end, fn) {
        let sum = 0, n = 0;
        for (let t = start + 0.05; t < end; t += 0.1) { sum += fn(t); n++; }
        return n ? sum / n : 0;
    },

    // log: { encounters, damage, spell_go, aura, combatant_info }, as written by chronicle_export.py,
    // plus players: the names of everyone in the raid
    // data: the sim's { gear, enchant, spells, buffs, talents }
    // Only the adds die in these fights
    NO_BOSS_PHASE: ['Majordomo Executus'],

    // The boss phase of a kill: damage on adds and time when nobody could attack the boss don't count
    bossPhase: function (log, fight) {
        const seconds = (Date.parse(fight.end_time) - Date.parse(fight.start_time)) / 1000;
        const { names, phases } = (log.bosses || {})[fight.id] || { phases: [[0, seconds]] };
        const friends = new Set(log.players || []);
        const during = e => e.encounter_id == fight.id && phases.some(([from, to]) => e.t >= from && e.t <= to);
        return {
            start: phases.length ? phases[0][0] : 0,
            length: phases.reduce((sum, [from, to]) => sum + to - from, 0),
            counts: e => during(e) && (names ? names.includes(e.target) : !friends.has(e.target)),
        };
    },

    // Enemies near a boss that Chronicle leaves out of its DPS
    NOT_COUNTED: { Lucifron: /^Core Hound$/, 'Broodlord Lashlayer': /^Corrupted .* Whelp$/ },

    // Chronicle's own DPS of a warrior, which includes most adds. It ranks the whole kill, but only the last phase of Razorgore.
    ranked: function (log, fight, playerName) {
        const { start_offset_ms: from, end_offset_ms: to } = fight.ranking_window || {};
        const start = (from || 0) / 1000;
        const end = to ? to / 1000 : (Date.parse(fight.end_time) - Date.parse(fight.start_time)) / 1000;
        const friends = new Set(log.players || []), left = this.NOT_COUNTED[fight.name];
        const counts = e => e.encounter_id == fight.id && e.caster == playerName && (!from || e.t >= start) && (!to || e.t <= end)
            && !friends.has(e.target) && !(left && left.test(e.target));
        return log.damage.reduce((sum, e) => counts(e) ? sum + (e.amount || 0) : sum, 0) / (end - start);
    },

    // What there is to compare: per boss killed, the warriors who fought it and their DPS on the boss
    fights: function (log) {
        const kills = {};
        for (const e of log.encounters) if (e.boss && e.kill_type == 'clean' && !this.NO_BOSS_PHASE.includes(e.name)) kills[e.name] = e; // the last one, like read()
        return Object.values(kills).map(fight => {
            const { length, counts } = this.bossPhase(log, fight), damage = {};
            for (const e of log.damage) if (counts(e)) damage[e.caster] = (damage[e.caster] || 0) + (e.amount || 0);
            return { boss: fight.name, warriors: Object.keys(damage).filter(w => damage[w]).map(w => ({ name: w, dps: damage[w] / length })) };
        });
    },

    read: function (log, playerName, bossName, data) {
        const view = this;
        const warnings = [];
        const fights = log.encounters.filter(e => e.name == bossName);
        const fight = fights.filter(e => e.kill_type == 'clean').pop();
        if (!fight) throw new Error(`No kill of ${bossName} in this log. Bosses: ${[...new Set(log.encounters.filter(e => e.boss).map(e => e.name))].join(', ')}`);
        if (view.NO_BOSS_PHASE.includes(bossName)) throw new Error(`${bossName} can't be compared: only the adds are killed in that fight.`);
        const { start: bossStart, length, counts } = view.bossPhase(log, fight);
        const here = list => list.filter(e => e.encounter_id == fight.id);

        const setup = view.readSetup(log, playerName, fight, data, warnings);
        const twohand = !!setup.gear.twohand;
        if (!twohand && !setup.gear.mainhand) {
            const weapon = setup.unknown.find(u => u.slot == 'mainhand');
            throw new Error(weapon ? `The sim doesn't have ${playerName}'s main hand weapon (item ${weapon.id}), so it can't compare this fight. If you know what it is, pick it from the list above.` : `No main hand weapon logged for ${playerName}.`);
        }

        // Leave out damage to the raid, such as Baron Geddon's Living Bomb
        const hits = log.damage.filter(e => counts(e) && e.caster == playerName && e.target != playerName);
        if (!hits.length) throw new Error(`${playerName} did no damage to ${bossName}`);
        // Cooldowns pressed just before the boss phase still count for it
        const castTimes = name => here(log.spell_go).filter(e => e.caster == playerName && e.t >= bossStart - 5).filter(e => view.spellName(e) == name).map(e => e.t);

        // Time spent fighting: from the first to the last attack, minus the time away from the boss
        const actions = hits.filter(e => !(e.hit || []).includes('Periodic')).map(e => e.t).sort((a, b) => a - b);
        const start = actions[0], end = actions[actions.length - 1];
        const gap = twohand ? view.MAX_GAP.twohand : view.MAX_GAP.dualwield;
        const pauses = [];
        for (let i = 1; i < actions.length; i++) // the first part of a gap is just the normal wait for the next swing
            if (actions[i] - actions[i - 1] > gap) pauses.push([actions[i - 1] + gap / 2 - start, actions[i] - start]);
        const paused = pauses.reduce((sum, p) => sum + p[1] - p[0], 0);
        const active = Math.min(end - start - paused, length);

        // Some fights have several bosses: use the debuffs and armor of the one they hit hardest
        const dealt = {};
        for (const e of hits) dealt[e.target] = (dealt[e.target] || 0) + (e.amount || 0);
        const main = Object.keys(dealt).sort((a, b) => dealt[b] - dealt[a])[0];

        // The boss drops below 20% health just before the first Execute on it by anyone in the log
        const executes = here(log.spell_go).filter(e => view.spellName(e) == 'Execute' && e.target == main).map(e => e.t);
        const firstExecute = executes.length ? Math.min(...executes) : null;
        const executeperc = firstExecute === null ? 0 : Math.min(Math.max((end - Math.max(firstExecute, start)) / (end - start) * 100, 0), 100);
        if (firstExecute === null) warnings.push('Nobody used Execute on this target, so the sim has no Execute phase.');

        const buffs = view.readBuffs(here(log.aura), playerName, start, end, setup.gear, warnings);
        const target = view.readTarget(here(log.aura), main, start, end);
        target.name = main;
        target.basearmor = view.BOSS_ARMOR[main] || view.DEFAULT_ARMOR;
        target.armor = target.armorLeft(target.basearmor);
        target.armorOverTime = target.armorChanges(target.basearmor);
        if (!view.BOSS_ARMOR[main]) warnings.push(`Armor of ${main} isn't known, so ${view.DEFAULT_ARMOR} is used.`);
        if (dealt[main] < 0.8 * Object.values(dealt).reduce((a, b) => a + b, 0)) warnings.push(`Only ${Math.round(100 * dealt[main] / Object.values(dealt).reduce((a, b) => a + b, 0))}% of the damage was on ${main}. The sim fights one target, so this comparison is rough.`);
        const rotation = view.readRotation(log, fight, playerName, data, setup, { castTimes, twohand, bossStart });

        return {
            player: playerName, boss: bossName, warnings, twohand, setup, buffs, target, rotation, executeperc,
            length, start, end, pauses, paused, active,
            // The sim does Bloodrage itself
            taken: here(log.taken || []).filter(e => e.target == playerName && e.sourceName != 'Bloodrage' && e.t >= start && e.t <= end)
                .sort((a, b) => a.t - b.t).map(e => [e.t - start, e.amount]),
            race: setup.race,
            sunder: view.readSunders(log, fight, playerName, { main, bosses: Object.keys(dealt), bossStart, start, end }),
            shout: view.readShout(log, fight, playerName, { bossStart, start, end }),
            actual: { ...view.readActual(hits, length), ranked: view.ranked(log, fight, playerName) },
        };
    },

    // Every item of this warrior the sim doesn't know, on any boss: [{ slot, id }]
    unknownItems: function (log, playerName, data) {
        const found = {};
        for (const { boss, warriors } of this.fights(log)) {
            if (!warriors.some(w => w.name == playerName)) continue;
            const fight = log.encounters.filter(e => e.name == boss && e.kill_type == 'clean').pop();
            try { for (const u of this.readSetup(log, playerName, fight, data, []).unknown) found[u.id] = u; }
            catch (e) { /* no gear or odd talents: comparing this boss says so */ }
        }
        return Object.values(found);
    },

    readSetup: function (log, playerName, fight, data, warnings) {
        const view = this;
        const order = {};
        log.encounters.slice().sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time)).forEach((e, i) => { order[e.id] = i; });
        const seen = log.combatant_info.filter(e => e.name == playerName && e.gear);
        const before = seen.filter(e => order[e.encounter_id] <= order[fight.id]);
        // The log often reports only part of a player's gear, so look back slot by slot. Later pulls are the last resort.
        const snaps = before.slice().sort((a, b) => order[b.encounter_id] - order[a.encounter_id] || b.t - a.t)
            .concat(seen.filter(e => !before.includes(e)));
        if (!snaps.length) throw new Error(`No gear logged for ${playerName}`);

        const race = (snaps.find(s => s.race) || {}).race;
        const gear = {}, enchant = {}, unknown = [];
        const worn = {};
        for (const i in view.SLOTS) {
            const snap = snaps.find(s => (s.gear[i] || {}).itemId);
            if (!snap) continue;
            const id = snap.gear[i].itemId, same = (data.same || {})[id] || view.SAME_ITEM[id] || id;
            const full = snaps.find(s => (s.gear[i] || {}).itemId == id && s.gear[i].enchantId);
            const temp = snaps.find(s => (s.gear[i] || {}).itemId == id && s.gear[i].temporaryEnchantId);
            worn[view.SLOTS[i]] = { id: same, enchants: [full && full.gear[i].enchantId, temp && temp.gear[i].temporaryEnchantId].filter(Boolean) };
        }
        if (worn.mainhand && data.gear.twohand.some(i => i.id == worn.mainhand.id)) {
            worn.twohand = worn.mainhand;
            delete worn.mainhand;
            delete worn.offhand; // may be left over from an earlier pull
        }
        for (const slot in worn) {
            const { id, enchants } = worn[slot];
            if (data.gear[slot].some(i => i.id == id)) gear[slot] = id;
            else unknown.push({ slot, id });
            for (const e of enchants) {
                if (view.NO_DAMAGE_ENCHANTS.includes(e)) continue;
                const match = (view.ENCHANTS[e] || []).find(id => (data.enchant[slot] || []).some(x => x.id == id));
                if (match) (enchant[slot] = enchant[slot] || []).push(match);
                else warnings.push(`Enchant ${e} on ${slot} isn't in the sim, so it is left out.`);
            }
        }
        for (const u of unknown) warnings.push(`Item ${u.id} (${u.slot}) isn't in the sim, so that slot is empty.`);

        const talented = snaps.find(s => s.talents && s.talents.trees);
        let talents = null;
        const usedefault = !talented && worn.twohand;
        if (usedefault) warnings.push('The log has no talents for this warrior, so the standard 20/31/0 Fury build is used.');
        if (!talented && !usedefault) warnings.push("The log has no talents for this warrior, so the sim's preset talents are used.");
        if (talented || usedefault) {
            const trees = talented ? talented.talents.trees : view.DEFAULT_TALENTS;
            talents = data.talents.map((tree, i) => tree.t.map(() => 0));
            view.TALENTS.forEach((map, i) => {
                if (trees[i].length != map.length) throw new Error(`Unexpected talent tree size in the log: ${trees[i]}`);
                map.forEach((to, from) => {
                    const points = +trees[i][from];
                    if (points > data.talents[i].t[to].m) throw new Error(`Talents don't match the sim's trees: ${data.talents[i].t[to].n} has ${points} points`);
                    talents[i][to] = points;
                });
            });
            if (/[1-9]/.test(trees[2] || '')) warnings.push('Protection talents are not read from the log.');
        }
        // A few empty slots cost a little DPS, many make the comparison meaningless
        return { race, gear, enchant, talents, unknown, unreliable: unknown.length >= 3 };
    },

    readBuffs: function (auras, playerName, start, end, gear, warnings) {
        const view = this;
        const byId = {};
        for (const e of auras) if (e.target == playerName && view.spellId(e)) (byId[view.spellId(e)] = byId[view.spellId(e)] || []).push(e);

        const ids = new Set(), other = [];
        let haste = 0, crit = 0, stance = null;
        for (const id in byId) {
            const name = view.spellName(byId[id][0]);
            const changes = view.auraChanges(byId[id]);
            const uptime = view.average(start, end, t => view.stacksAt(changes, t) ? 1 : 0);
            if (view.OWN_ITEMS[id] && Object.values(gear).includes(view.OWN_ITEMS[id])) continue;
            if (view.OUTSIDE_HASTE[id] || view.OUTSIDE_CRIT[id]) {
                const stacks = view.average(start, end, t => view.stacksAt(changes, t));
                haste += (view.OUTSIDE_HASTE[id] || 0) * stacks;
                crit += (view.OUTSIDE_CRIT[id] || 0) * stacks;
                continue;
            }
            const buff = view.BUFFS[id];
            if ([2457, 71, 2458].includes(buff)) {
                if (!stance || uptime > stance.uptime) stance = { id: buff, uptime };
            }
            else if (buff) {
                if (uptime >= 0.5) ids.add(buff);
            }
            else if (uptime >= 0.1 && byId[id].some(e => e.isBuff) && !view.IGNORED.includes(name)) other.push(name);
        }
        if (other.length) warnings.push(`Buffs the sim doesn't use: ${[...new Set(other)].join(', ')}.`);
        ids.add(stance && stance.id != 71 ? stance.id : 2458);
        if (ids.has(9885)) ids.add(17055); // the log doesn't say if it was improved; raids nearly always have it
        return { ids: [...ids], haste, crit };
    },

    // What the raid did to the boss
    readTarget: function (auras, bossName, start, end) {
        const view = this;
        const changes = table => Object.keys(table).map(id => ({
            armor: table[id], changes: view.auraChanges(auras.filter(e => e.target == bossName && view.spellId(e) == id)),
        }));
        const strongest = (list, t) => Math.max(0, ...list.map(d => d.armor * view.stacksAt(d.changes, t)));
        const sunder = changes(view.SUNDER), expose = changes(view.EXPOSE), faerie = changes(view.FAERIE), reck = changes(view.RECKLESSNESS);
        const hemo = view.auraChanges(auras.filter(e => e.target == bossName && view.spellId(e) == view.HEMORRHAGE));
        const arthas = view.auraChanges(auras.filter(e => e.target == bossName && view.spellId(e) == view.GIFT_OF_ARTHAS));
        const left = (armor, t) => Math.max(armor - Math.max(strongest(sunder, t), strongest(expose, t)) - strongest(faerie, t) - strongest(reck, t), 0);
        const times = [start].concat(...[sunder, expose, faerie, reck].flat().map(d => d.changes.map(c => c.t))).filter(t => t >= start && t < end).sort((a, b) => a - b);
        const up = list => view.average(start, end, t => view.stacksAt(list, t) ? 1 : 0);
        return {
            // Average armor left on a boss that starts with this much
            armorLeft: armor => Math.round(view.average(start, end, t => left(armor, t))),
            // The same over time: [[seconds from the first attack, armor left]]
            armorChanges: armor => times.map(t => [t - start, left(armor, t)]).filter((c, i, all) => !i || c[1] != all[i - 1][1]),
            faerie: view.average(start, end, t => strongest(faerie, t) ? 1 : 0) >= 0.5,
            hemorrhage: up(hemo),
            giftOfArthas: up(arthas) >= 0.5,
        };
    },

    // A normal rotation for the weapons used, with the cooldowns this warrior had available
    readRotation: function (log, fight, playerName, data, setup, { castTimes, twohand, bossStart }) {
        const view = this;
        const fightStart = Date.parse(fight.start_time) + 1000 * bossStart;
        const startOf = {};
        for (const e of log.encounters) startOf[e.id] = Date.parse(e.start_time);
        const ready = (name, cooldown) => !log.spell_go.some(e => {
            if (e.caster != playerName || view.spellName(e) != name || startOf[e.encounter_id] === undefined) return false;
            const ago = (fightStart - startOf[e.encounter_id]) / 1000 - e.t;
            return ago > 0 && ago < cooldown;
        });
        const used = name => castTimes(name).length;
        const talent = (tree, name) => {
            // No talents in the log: go by the abilities they used anywhere in it
            if (!setup.talents) return log.spell_go.some(e => e.caster == playerName && view.spellName(e) == name);
            return setup.talents[tree][data.talents[tree].t.findIndex(t => t.n == name)];
        };

        const notes = [];
        const list = [
            { id: 25286, minrage: twohand ? 80 : 30, minrageactive: true, unqueue: 50, unqueueactive: twohand, expriority: 0 },
            { id: 25289 },
            { id: 2687, timetoend: 10, timetoendactive: true },
            { id: 20662, priority: 8, expriority: 8 },
            { id: 1680, maincd: twohand ? .1 : 2, maincdactive: true, priority: 7, expriority: 0 },
        ];
        // Sundering is a job the raid hands out, so copy what they did
        const sunders = used('Sunder Armor');
        if (sunders) list.push({ id: 11597, globals: String(sunders), globalsactive: true, priority: 10, expriority: 0 });
        if (talent(1, 'Bloodthirst')) list.push({ id: 23894, priority: twohand ? 8 : 9, expriority: 9 });
        if (talent(0, 'Mortal Strike')) list.push({ id: 27580, priority: 8, expriority: 9 });
        if (twohand) list.push({ id: 11605, minrage: 30, minrageactive: true, maincd: .1, maincdactive: true, priority: 9, expriority: 0, swingpercent: 60, swingpercentactive: true });
        if (talent(1, 'Death Wish')) {
            if (used('Death Wish') || ready('Death Wish', 180)) {
                list.push({ id: 12328, timetoend: 31, timetoendactive: true, crusaders: 0, unused: !used('Death Wish') });
                if (!used('Death Wish')) notes.push('Death Wish was ready but not used.');
            }
            else notes.push('Death Wish was on cooldown from an earlier pull, so the sim leaves it out too.');
        }
        if (setup.race == 'Orc' && (used('Blood Fury') || ready('Blood Fury', 120))) {
            list.push({ id: 20572, timetoend: 16, timetoendactive: true, unused: !used('Blood Fury') });
            if (!used('Blood Fury')) notes.push('Blood Fury was ready but not used.');
        }
        // Long cooldowns and consumables: only if they used them on this pull
        if (used('Perception')) list.push({ id: 20600, timetoend: 21, timetoendactive: true });
        if (used('Recklessness')) list.push({ id: 1719, timetoend: 13, timetoendactive: true });
        if (used('Juju Flurry')) list.push({ id: 16322, timetoend: 20, timetoendactive: true });
        if (used('Mighty Rage')) list.push({ id: 17528, timetoend: 20, timetoendactive: true, crusaders: 0 });
        for (const spell of data.spells) {
            if (spell.item && Object.values(setup.gear).includes(spell.id))
                list.push({ id: spell.id, timetoendactive: true, timetoend: spell.timetoend || 20 });
        }
        return { list, notes };
    },

    // Sunder Armor by this warrior and by everyone. Stacks and times are for the boss they hit hardest.
    SUNDER_LASTS: 30,
    readSunders: function (log, fight, playerName, { main, bosses, bossStart, start, end }) {
        const view = this;
        const here = list => list.filter(e => e.encounter_id == fight.id);
        const casts = here(log.spell_go).filter(e => view.spellName(e) == 'Sunder Armor' && bosses.includes(e.target) && e.t >= bossStart - 5).sort((a, b) => a.t - b.t);
        // Only misses, dodges and parries are in the damage list
        const missed = here(log.damage).filter(e => (e.sourceName || view.spellName(e)) == 'Sunder Armor' && ['Miss', 'Dodge', 'Parry'].some(f => (e.hit || []).includes(f)));
        const failed = c => missed.some(m => m.caster == c.caster && m.target == c.target && Math.abs(m.t - c.t) < 0.5);
        const auras = here(log.aura).filter(e => e.target == main);
        const list = ids => Object.keys(ids).flatMap(id => view.auraChanges(auras.filter(e => view.spellId(e) == id))).sort((a, b) => a.t - b.t);
        const stacks = list(view.SUNDER), expose = list(view.EXPOSE);
        const full = t => view.stacksAt(stacks, t) >= 5 || view.stacksAt(expose, t) > 0;
        const own = casts.filter(c => c.caster == playerName);
        // Extra: the boss already had 5 stacks and they would have lasted for a good while
        let last = null, extra = 0;
        for (const c of casts.filter(c => c.target == main && !failed(c))) {
            if (c.caster == playerName && last !== null && view.stacksAt(stacks, c.t - 0.05) >= 5 && c.t - last < view.SUNDER_LASTS - 10) extra++;
            last = c.t;
        }
        const first = stacks.find(s => s.stacks >= 5);
        return {
            used: own.length, missed: own.filter(failed).length, extra, raid: casts.length,
            fullAfter: first ? Math.max(first.t - bossStart, 0) : null, full: view.average(start, end, t => full(t) ? 1 : 0),
            exposed: view.average(start, end, t => view.stacksAt(expose, t) ? 1 : 0),
        };
    },

    // Battle Shout on this warrior. Logs miss some of its buff events, so every shout by them or a groupmate counts for its full time too.
    SHOUT_LASTS: 120,
    readShout: function (log, fight, playerName, { bossStart, start, end }) {
        const view = this;
        const startOf = {};
        for (const e of log.encounters) startOf[e.id] = Date.parse(e.start_time) / 1000;
        const isShout = e => view.spellName(e) == 'Battle Shout' && startOf[e.encounter_id] !== undefined;
        const at = e => startOf[e.encounter_id] - startOf[fight.id] + e.t; // seconds from this pull, also for earlier ones
        const casts = log.spell_go.filter(isShout).map(e => ({ t: at(e), caster: e.caster }));
        const gained = log.aura.filter(e => isShout(e) && e.target == playerName && e.state == 'StateAdded').map(at);
        // Groupmates: somewhere in the log the warrior got the buff the moment they shouted
        const group = new Set([playerName]);
        for (const c of casts) if (gained.some(t => Math.abs(t - c.t) < 0.3)) group.add(c.caster);
        const spans = casts.filter(c => group.has(c.caster)).map(c => [c.t, c.t + view.SHOUT_LASTS]);
        // What the buff events of this fight say, but no longer than a shout can last
        const changes = view.auraChanges(log.aura.filter(e => e.encounter_id == fight.id && isShout(e) && e.target == playerName));
        changes.forEach((c, i) => { if (c.stacks) spans.push([c.t, Math.min((changes[i + 1] || { t: Infinity }).t, c.t + view.SHOUT_LASTS)]); });
        const up = t => spans.some(([from, to]) => t >= from && t < to);
        const during = casts.filter(c => c.t >= bossStart - 5 && c.t <= end);
        return {
            casts: during.filter(c => c.caster == playerName).length, uptime: view.average(start, end, t => up(t) ? 1 : 0),
            late: up(start) ? 0 : Math.min(end, ...spans.map(([from]) => from).filter(t => t > start)) - start,
        };
    },

    // Damage, casts and hit table per ability. Rows use the same keys as simulated().
    readActual: function (hits, length) {
        const view = this;
        const rows = {};
        let total = 0;
        for (const e of hits) {
            const flags = e.hit || [];
            let name = e.sourceName || view.spellName(e);
            if (name == 'Auto Attack') name = flags.includes('OffHand') ? 'Off hand' : 'Main hand';
            if (name == 'Deep Wound') name = 'Deep Wounds';
            const row = rows[name] = rows[name] || view.emptyRow();
            row.damage += e.amount || 0;
            total += e.amount || 0;
            if (flags.includes('Immune') || flags.includes('Evade')) continue;
            row.count++;
            if (flags.includes('Miss')) row.miss++;
            else if (['Dodge', 'Parry'].some(f => flags.includes(f))) row.dodge++;
            else if (flags.includes('Crit')) row.crit++;
            else if (flags.includes('Glancing')) row.glance++;
        }
        // Cleaving abilities can hit two bosses per cast
        for (const name of ['Whirlwind', 'Cleave']) {
            const times = hits.filter(e => (e.sourceName || view.spellName(e)) == name).map(e => e.t).sort((a, b) => a - b);
            if (rows[name]) rows[name].count = times.filter((t, i) => !i || t - times[i - 1] > 0.5).length;
        }
        return { damage: total, dps: total / length, rows };
    },

    // The circumstances of a kill, without the warrior: times in seconds and what the raid added
    fightOf: function (profile) {
        const { length, end, executeperc, pauses, target, buffs } = profile, round = x => +x.toFixed(1);
        return {
            length: round(length), start: 0, end: round(end - profile.start), executeperc: round(executeperc),
            pauses: pauses.map(p => p.map(round)), taken: profile.taken.map(([t, amount]) => [round(t), amount]), haste: round(buffs.haste), crit: round(buffs.crit),
            target: {
                armor: target.armor, armorOverTime: target.armorOverTime.map(([t, armor]) => [round(t), armor]),
                faerie: target.faerie, giftOfArthas: target.giftOfArthas, hemorrhage: +target.hemorrhage.toFixed(2),
            },
        };
    },

    // The same warrior (gear, talents, own buffs) in another fight
    inFight: function (profile, { haste, crit, target, ...fight }) {
        return { ...profile, ...fight, buffs: { ...profile.buffs, haste, crit }, target: { ...profile.target, ...target } };
    },

    buttons: function (rows) {
        return this.BUTTONS.reduce((sum, name) => sum + (rows[name] ? rows[name].count : 0), 0);
    },

    emptyRow: () => ({ damage: 0, count: 0, miss: 0, dodge: 0, crit: 0, glance: 0 }),

    // The same table for a finished simulation, per fight
    simulated: function (player, iterations) {
        const rows = {};
        const add = (name, damage, data) => {
            const row = this.emptyRow();
            row.damage = damage / iterations;
            if (data) {
                row.count = data.reduce((a, b) => a + b, 0) / iterations;
                [, row.miss, row.dodge, row.crit, row.glance] = data.map(n => n / iterations);
            }
            rows[name] = row;
        };
        add('Main hand', player.mh.totaldmg, player.mh.data);
        if (player.oh) add('Off hand', player.oh.totaldmg, player.oh.data);
        const procs = player.mh.totalprocdmg + (player.oh ? player.oh.totalprocdmg : 0);
        if (procs) add('Procs', procs);
        for (const list of [player.spells, player.auras])
            for (const key in list)
                if (list[key].totaldmg) add(key.startsWith('deepwounds') ? 'Deep Wounds' : list[key].name.replace(/([a-z])([A-Z])/g, '$1 $2'), list[key].totaldmg, list[key].data);
        return rows;
    },
};

if (typeof module !== 'undefined') module.exports = CHRONICLE;
