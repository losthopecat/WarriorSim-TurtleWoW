// Downloads a raid log from Chronicle Classic (Octo WoW) and turns it into the form CHRONICLE.read() expects.
var CHRONICLELOG = {

    SITE: 'https://octo.chronicleclassic.com',

    // The parts of github.com/Emyrk/chronicle api/chronicleproto/chronicle.proto that are needed here.
    // field number: [name, type], where a type in this table is a message and '[]' means repeated
    MESSAGES: {
        Meta: { 2: ['offsetMilli', 'int'] },
        Spell: { 1: ['id', 'int'], 2: ['name', 'string'] },
        Damage: { 1: ['meta', 'Meta'], 3: ['caster', 'string'], 4: ['sourceName', 'string'], 5: ['target', 'string'], 6: ['hitType', 'int'], 7: ['amount', 'int'], 10: ['spellData', 'Spell'] },
        SpellGo: { 1: ['meta', 'Meta'], 3: ['spellData', 'Spell'], 4: ['caster', 'string'], 5: ['target', 'string'] },
        Aura: { 1: ['meta', 'Meta'], 2: ['target', 'string'], 4: ['currentAmount', 'int'], 6: ['state', 'int'], 7: ['spellData', 'Spell'], 8: ['isBuff', 'bool'] },
        GearSlot: { 1: ['itemId', 'int'], 2: ['enchantId', 'int'], 3: ['temporaryEnchantId', 'int'] },
        Talents: { 2: ['trees', 'string[]'] },
        CombatantInfo: { 1: ['meta', 'Meta'], 2: ['guid', 'string'], 3: ['name', 'string'], 5: ['race', 'string'], 8: ['gear', 'GearSlot[]'], 9: ['talents', 'Talents'] },
    },
    STREAMS: { combatant_info: 'CombatantInfo', damage: 'Damage', spell_go: 'SpellGo', aura: 'Aura' },

    HIT_FLAGS: {
        0x1: 'OffHand', 0x2: 'Hit', 0x4: 'Crit', 0x20: 'Miss', 0x100: 'Glancing', 0x400: 'Evade', 0x800: 'Dodge',
        0x1000: 'Parry', 0x2000: 'Immune', 0x200000: 'Periodic', 0x400000: 'MainHand',
    },
    NO_ATTACK: 0x200000 | 0x2000 | 0x400, // periodic, immune, evade
    BOSS_GONE: 10, // seconds without any attack on the boss that mean it can't be attacked, such as Ragnaros under the lava
    AURA_STATES: ['StateUnknown', 'StateAdded', 'StateRemoved', 'StateModified'],

    // The log's id, from a link or the id itself
    parseUrl: function (text) {
        text = text.trim();
        const link = text.match(/^(?:https?:\/\/)?([^/\s]+)\/instances\/([\w-]+)/i);
        if (link && link[1].toLowerCase() == 'octo.chronicleclassic.com') return link[2];
        if (link && /(^|\.)chronicleclassic\.com$/i.test(link[1])) throw new Error('Only logs from octo.chronicleclassic.com work here.');
        if (/^[\w-]{8,}$/.test(text)) return text;
        throw new Error(`That isn't a raid link. It should look like ${this.SITE}/instances/...`);
    },

    // Downloads and reads a log. progress(text) is called before each part.
    download: async function (url, progress = () => {}) {
        const api = `${this.SITE}/api/external/v1/raidlogs/instances/${this.parseUrl(url)}`;
        progress('Finding the raid...');
        const instance = await (await this.get(api)).json();
        const names = Object.keys(this.STREAMS), streams = {};
        for (const [i, name] of names.entries()) {
            progress(`Downloading the log (${i + 1} of ${names.length})...`);
            const response = await this.get(`${api}/events/${name}`, true);
            streams[name] = response ? await this.unzip(await response.arrayBuffer()) : null;
        }
        progress('Reading the log...');
        return this.build(instance, streams);
    },

    get: async function (url, optional) {
        for (let attempt = 0; ; attempt++) {
            let response;
            try { response = await fetch(url); }
            catch (e) { throw new Error("Couldn't reach Chronicle. Check your internet connection and try again."); }
            if (response.ok) return response;
            if (response.status == 404 && optional) return null;
            if (response.status == 404) throw new Error("Chronicle doesn't have this raid. Check the link.");
            if (response.status == 429 && attempt < 2) { // about 60 requests a minute
                await new Promise(done => setTimeout(done, 1000 * Math.min(+response.headers.get('Retry-After') || 10, 30)));
                continue;
            }
            if (response.status == 429) throw new Error('Chronicle is limiting downloads right now. Wait a minute and try again.');
            throw new Error(`Chronicle answered with error ${response.status}. Try again later.`);
        }
    },

    unzip: async function (buffer) {
        const bytes = new Uint8Array(buffer);
        if (bytes[0] != 0x1f || bytes[1] != 0x8b) return bytes; // the browser already did it
        if (typeof DecompressionStream === 'undefined') throw new Error('This browser is too old to read raid logs. Please update it.');
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    },

    // instance: the raid's JSON. streams: { name: unzipped bytes or null }
    build: function (instance, streams) {
        const view = this;
        if (!streams.damage || !streams.combatant_info) throw new Error('This log has no damage or gear data.');
        const upper = o => Object.fromEntries(Object.entries(o || {}).map(([guid, value]) => [guid.toUpperCase(), value]));
        const players = upper(instance.players), units = upper(instance.units), byEntry = instance.names_by_entry || {};
        const warriors = new Set(Object.keys(players).filter(g => String(players[g].class).toUpperCase() == 'WARRIOR'));
        if (!warriors.size) throw new Error('There are no warriors in this raid.');
        const starts = {};
        for (const e of instance.encounters) starts[e.id] = view.time(e.start_time);
        const label = guid => {
            const g = guid.toUpperCase();
            if (players[g]) return players[g].name;
            const unit = units[g] || {};
            return unit.name || byEntry[unit.entry] || guid;
        };

        const log = {
            name: instance.name,
            encounters: instance.encounters.map(({ id, name, boss, kill_type, start_time, end_time, ranking_window }) => ({ id, name, boss, kill_type, start_time, end_time, ranking_window })),
            players: Object.values(players).map(p => p.name),
            warriors: [...warriors].map(g => players[g].name),
        };
        // When the bosses were being attacked by anyone: { encounter id: { names, phases: [[from, to], ...] } }, in seconds from the pull
        const bosses = {}, attacks = {};
        for (const e of instance.encounters) {
            const ids = (e.hostiles || []).filter(h => h.boss).map(h => h.id.toUpperCase());
            if (e.boss && ids.length) { bosses[e.id] = new Set(ids); attacks[e.id] = []; }
        }
        // Damage the warriors took, whoever did it: it gives rage
        log.taken = [];
        for (const stream in view.STREAMS) {
            const list = log[stream] = [];
            if (!streams[stream]) continue;
            view.frames(streams[stream], view.STREAMS[stream], (encounter, first, e) => {
                if (stream == 'damage' && bosses[encounter] && e.target && bosses[encounter].has(e.target.toUpperCase())
                    && e.caster && players[e.caster.toUpperCase()] && !(e.hitType & view.NO_ATTACK))
                    attacks[encounter].push(first + ((e.meta || {}).offsetMilli || 0) - starts[encounter]);
                const warrior = guid => !!guid && warriors.has(guid.toUpperCase());
                if (stream == 'damage' && warrior(e.target) && e.amount > 0 && starts[encounter] !== undefined)
                    log.taken.push({ encounter_id: encounter, t: Math.round(first + ((e.meta || {}).offsetMilli || 0) - starts[encounter]) / 1000,
                        target: label(e.target), sourceName: e.sourceName || (e.spellData || {}).name, amount: e.amount });
                // Auras: on warriors, and on enemies whoever put them there
                const wanted = stream == 'aura' ? warrior(e.target) || (e.target && !players[e.target.toUpperCase()]) : warrior(e.guid || e.caster);
                if (!wanted) return;
                const start = starts[encounter] === undefined ? first : starts[encounter];
                e.encounter_id = encounter;
                e.t = Math.round(first + ((e.meta || {}).offsetMilli || 0) - start) / 1000;
                delete e.meta;
                if (e.guid) e.name = label(e.guid);
                if (e.caster) e.caster = label(e.caster);
                if (e.target) e.target = label(e.target);
                if (e.hitType) e.hit = Object.keys(view.HIT_FLAGS).filter(bit => e.hitType & bit).map(bit => view.HIT_FLAGS[bit]);
                if (e.state !== undefined) e.state = view.AURA_STATES[e.state];
                list.push(e);
            });
        }
        log.bosses = {};
        for (const id in bosses) {
            const phases = [];
            for (const t of attacks[id].map(ms => Math.round(ms) / 1000).sort((a, b) => a - b)) {
                const last = phases[phases.length - 1];
                if (last && t - last[1] <= view.BOSS_GONE) last[1] = t;
                else phases.push([t, t]);
            }
            log.bosses[id] = { names: [...new Set([...bosses[id]].map(label))], phases: phases.filter(([from, to]) => to > from) };
        }
        return log;
    },

    // Milliseconds, keeping the part Date.parse drops
    time: iso => Date.parse(iso.replace(/\.\d+/, '')) + 1000 * +((iso.match(/\.\d+/) || [0])[0]),

    // A stream is a list of frames: encounter id, time of the first event, number of events, size, events
    frames: function (data, message, callback) {
        const reader = { data, at: 0 }, text = new TextDecoder();
        while (reader.at < data.length) {
            const size = this.varint(reader);
            const encounter = text.decode(data.subarray(reader.at, reader.at += size));
            const first = this.varint(reader), count = this.varint(reader), length = this.varint(reader);
            const end = reader.at + length;
            for (let i = 0; i < count; i++) {
                const size = this.varint(reader);
                callback(encounter, first, this.decode(reader, reader.at + size, message, text));
            }
            if (reader.at != end) throw new Error('The log is damaged or in a format this page can\'t read.');
        }
    },

    // One protobuf message. Fields left at their default (0, "") are absent.
    decode: function (reader, end, message, text) {
        const fields = this.MESSAGES[message], out = {};
        while (reader.at < end) {
            const key = this.varint(reader), wire = key & 7, field = fields[key >>> 3];
            let value, stop;
            if (wire == 0) value = this.varint(reader);
            else if (wire == 1) reader.at += 8;
            else if (wire == 5) reader.at += 4;
            else if (wire == 2) { const size = this.varint(reader); stop = reader.at + size; }
            else throw new Error('The log is damaged or in a format this page can\'t read.');
            if (field) {
                const type = field[1].replace('[]', '');
                if (type == 'bool') value = !!value;
                else if (type == 'string') value = text.decode(reader.data.subarray(reader.at, stop));
                else if (type != 'int') value = this.decode(reader, stop, type, text);
                if (field[1].endsWith('[]')) (out[field[0]] = out[field[0]] || []).push(value);
                else out[field[0]] = value;
            }
            if (stop !== undefined) reader.at = stop;
        }
        return out;
    },

    varint: function (reader) {
        const data = reader.data, start = reader.at;
        let value = 0, scale = 1, b;
        do {
            if (reader.at >= data.length) throw new Error('The log is damaged or incomplete.');
            b = data[reader.at++];
            value += (b & 0x7f) * scale;
            scale *= 128;
        } while (b & 0x80);
        if (reader.at - start < 8) return value;
        // Too big for exact numbers, or negative
        let exact = BigInt(0);
        for (let i = reader.at - 1; i >= start; i--) exact = exact * BigInt(128) + BigInt(data[i] & 0x7f);
        return Number(BigInt.asIntN(64, exact));
    },
};

if (typeof module !== 'undefined') module.exports = CHRONICLELOG;
