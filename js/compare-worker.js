// Reads raid logs and runs the sims for the Compare Log page, so the page itself stays responsive.
importScripts(
    './data/levelstats.min.js',
    './data/gear_turtle.min.js',
    './data/enchants_turtle.min.js',
    './data/talents_turtle.min.js',
    './data/spells_turtle.min.js',
    './data/buffs_turtle.min.js',
    './data/presets_turtle.min.js',
    './classes/player.min.js',
    './classes/simulation.min.js',
    './classes/spell.min.js',
    './classes/weapon.min.js',
    './globals.min.js',
    './chronicle.min.js',
    './chronicle-log.min.js',
    './chronicle-sim.min.js',
);

var raidlog;

const JOBS = {
    load: async ({ url }, progress) => {
        raidlog = await CHRONICLELOG.download(url, progress);
        return { name: raidlog.name, fights: CHRONICLE.fights(raidlog) };
    },
    // Functions can't be sent to the page, and it doesn't need them
    read: ({ player, boss, same }) => JSON.parse(JSON.stringify(CHRONICLE.read(raidlog, player, boss, { gear, enchant, spells, buffs, talents, same }))),
    unknown: ({ player }) => CHRONICLE.unknownItems(raidlog, player, { gear, enchant, spells, buffs, talents }),
    simulate: ({ profile, options }) => {
        const result = CHRONICLESIM.simulate(profile, options);
        delete result.player;
        return result;
    },
};

onmessage = async ({ data: { id, job, params } }) => {
    try {
        const result = await JOBS[job](params, progress => postMessage({ id, progress }));
        postMessage({ id, result });
    }
    catch (e) {
        postMessage({ id, error: e.message });
    }
};
