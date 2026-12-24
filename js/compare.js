var SIM = SIM || {}

// The Compare Log panel: paste a raid link, pick a warrior and a boss, and compare them with the sim
SIM.COMPARE = {

    FIGHTS: 2000, // simulated per result; about +/- 0.5%

    init: function () {
        var view = this;
        view.variables();
        view.events();
    },

    variables: function () {
        var view = this;
        view.body = $('body');
        view.section = view.body.find('section.compare');
        view.close = view.section.find('.btn-close');
        view.url = view.section.find('input[name="logurl"]');
        view.load = view.section.find('.js-loadlog');
        view.picker = view.section.find('.picker');
        view.raid = view.section.find('.raid');
        view.player = view.section.find('select[name="logplayer"]');
        view.boss = view.section.find('select[name="logboss"]');
        view.run = view.section.find('.js-comparelog');
        view.runall = view.section.find('.js-compareall');
        view.unknown = view.section.find('.unknown');
        view.status = view.section.find('.status');
        view.result = view.section.find('.result');
        view.jobs = 0;
    },

    events: function () {
        var view = this;

        view.close.click(function (e) {
            e.preventDefault();
            view.hide();
            view.body.addClass('sidebar-mobile-open');
        });

        $('.sidebar .js-compare').click(function (e) {
            e.preventDefault();
            const open = !view.section.hasClass('active');
            $('.sidebar').find('.js-stats, .js-settings, .js-profiles').removeClass('active');
            $('section.stats, section.settings, section.profiles').removeClass('active');
            $(this).toggleClass('active', open);
            window.scrollTo(0, 0);
            view.section.css('min-height', view.body.outerHeight() + 'px').toggleClass('active', open);
            view.body.removeClass('sidebar-mobile-open');
            if (open) view.url.focus();
        });

        // The other panels open in the same place
        $('.sidebar').find('.js-stats, .js-settings, .js-profiles').click(() => view.hide());

        view.section.find('form').submit(function (e) {
            e.preventDefault();
            view.loadLog();
        });
        view.player.change(() => { view.listBosses(); view.listUnknown(); });
        view.unknown.on('change', 'select', function () {
            const same = view.sameItems(), id = $(this).data('id');
            if ($(this).val()) same[id] = +$(this).val();
            else delete same[id];
            try { localStorage.compareitems = JSON.stringify(same); }
            catch (e) { view.same = same; } // storage is off: keep it until the page is closed
            view.raids = {};
            view.result.empty();
            view.say('Saved. Click Compare or All bosses.');
        });
        view.run.click(function (e) {
            e.preventDefault();
            view.compare();
        });
        view.runall.click(function (e) {
            e.preventDefault();
            view.compareAll();
        });
        view.result.on('click', '.js-boss', function (e) {
            e.preventDefault();
            view.boss.val($(this).text());
            view.compare();
        });
    },

    hide: function () {
        $('.sidebar .js-compare').removeClass('active');
        this.section.removeClass('active');
    },

    // The first worker keeps the log. All of them run sims.
    startWorkers: function () {
        var view = this;
        if (view.workers) return;
        view.waiting = [];
        view.workers = Array.from({ length: Math.max(2, MAX_WORKERS) }, () => {
            const state = { worker: new Worker('./dist/js/compare-worker.min.js'), task: null };
            state.worker.onmessage = ({ data }) => {
                const task = state.task;
                if (!task || data.id != task.id) return;
                if (data.progress) return task.progress && task.progress(data.progress);
                state.task = null;
                view.nextTask();
                if (data.error !== undefined) task.reject(new Error(data.error));
                else task.resolve(data.result);
            };
            state.worker.onerror = () => {
                // Start over with new workers next time
                const tasks = view.workers ? view.workers.map(w => w.task).filter(Boolean).concat(view.waiting) : [];
                view.stopWorkers();
                for (const task of tasks) task.reject(new Error('The comparison could not run. Reload the page and try again.'));
            };
            return state;
        });
    },

    stopWorkers: function () {
        var view = this;
        if (view.workers) view.workers.forEach(w => w.worker.terminate());
        view.workers = null;
        view.waiting = [];
    },

    // Runs a job in a free worker. first: only in the one that has the log
    ask: function (job, params, { first, progress } = {}) {
        var view = this;
        view.startWorkers();
        return new Promise((resolve, reject) => {
            view.waiting.push({ id: ++view.jobs, job, params, first, progress, resolve, reject });
            view.nextTask();
        });
    },

    nextTask: function () {
        var view = this;
        if (!view.workers) return;
        view.workers.forEach((state, i) => {
            if (state.task) return;
            const next = view.waiting.findIndex(task => !task.first || i == 0);
            if (next < 0) return;
            state.task = view.waiting.splice(next, 1)[0];
            const { id, job, params } = state.task;
            state.worker.postMessage({ id, job, params });
        });
    },

    setBusy: function (busy) {
        this.section.find('.js-loadlog, .js-comparelog, .js-compareall, .js-boss, select, input').prop('disabled', busy);
        this.section.toggleClass('busy', busy);
    },

    say: function (text, error) {
        this.status.text(text).toggleClass('error', !!error);
    },

    loadLog: async function () {
        var view = this;
        view.picker.removeClass('open');
        view.result.empty();
        view.fights = null;
        view.raids = {}; // finished whole raid tables per warrior
        view.setBusy(true);
        try {
            view.say('Starting...');
            const { name, fights } = await view.ask('load', { url: view.url.val() }, { first: true, progress: text => view.say(text) });
            const usable = fights.filter(f => f.warriors.length);
            if (!usable.length) throw new Error('No boss kills with warriors in this log.');
            view.fights = usable;
            const names = [...new Set(usable.flatMap(f => f.warriors.map(w => w.name)))].sort((a, b) => a.localeCompare(b));
            view.raid.text(`${name}: ${usable.length} boss kills, ${names.length} warriors`);
            view.player.empty().append(names.map(n => $('<option>').val(n).text(n)));
            view.listBosses();
            view.listUnknown();
            view.picker.addClass('open');
            view.say('');
        }
        catch (e) { view.say(e.message, true); }
        view.setBusy(false);
    },

    // What the user said unknown items really are: { id in the log: id in the sim }
    sameItems: function () {
        if (this.same) return this.same;
        try { return JSON.parse(localStorage.compareitems || '{}'); }
        catch (e) { return {}; }
    },

    listUnknown: async function () {
        var view = this;
        const player = view.player.val();
        view.unknown.empty();
        let items;
        try { items = await view.ask('unknown', { player }, { first: true }); }
        catch (e) { return; } // comparing says what is wrong
        if (view.player.val() != player || !items.length) return;
        view.unknown.empty();
        const same = view.sameItems();
        const names = { mainhand: 'Main hand', offhand: 'Off hand', finger1: 'Ring 1', finger2: 'Ring 2', trinket1: 'Trinket 1', trinket2: 'Trinket 2' };
        view.unknown.append($('<p>').text(`The sim doesn't know these items of ${player}. Most are transmogrified: the log shows a made-up number. If you know what they really are, pick them here. It is remembered for next time.`));
        for (const { slot, id } of items) {
            const list = gear[slot].concat(slot == 'mainhand' ? gear.twohand : []).slice().sort((a, b) => a.name.localeCompare(b.name));
            view.unknown.append($('<label>').text(`${names[slot] || slot[0].toUpperCase() + slot.slice(1)} (${id}) `).append(
                $('<select>').data('id', id).prop('disabled', view.section.hasClass('busy')).append($('<option value="">').text("Don't know: leave empty"), list.map(i => $('<option>').val(i.id).text(i.name))).val(same[id] || '')));
        }
    },

    listBosses: function () {
        var view = this;
        const player = view.player.val(), before = view.boss.val();
        view.boss.empty();
        for (const { boss, warriors } of view.fights) {
            const w = warriors.find(w => w.name == player);
            if (w) view.boss.append($('<option>').val(boss).text(`${boss} (${view.number(w.dps)} DPS)`));
        }
        if (view.boss.find('option').toArray().some(o => o.value == before)) view.boss.val(before);
    },

    compare: async function () {
        var view = this;
        view.result.empty();
        view.setBusy(true);
        try {
            view.say('Reading gear, talents and buffs...');
            const profile = await view.ask('read', { player: view.player.val(), boss: view.boss.val(), same: view.sameItems() }, { first: true });
            let done = 0;
            const run = async (profile, options) => {
                const result = await view.ask('simulate', { profile, options });
                view.say(`Simulating the fight... ${++done} runs done`);
                return result;
            };
            view.say('Simulating the fight...');
            const model = view.model(profile.boss);
            const result = await CHRONICLESIM.compare(profile, run, view.FIGHTS, model);
            view.show(profile, result, model);
            view.say('');
        }
        catch (e) { view.say(e.message, true); }
        view.setBusy(false);
    },

    model: boss => (typeof fights !== 'undefined' && fights[boss]) || null,

    // Every boss of the raid for one warrior. Fewer simulated fights than for one boss: about +/- 1%
    compareAll: async function () {
        var view = this;
        const player = view.player.val(), bosses = view.boss.find('option').toArray().map(o => o.value);
        view.result.empty();
        if (view.raids[player]) return view.showAll(player, view.raids[player], bosses.length);
        view.setBusy(true);
        const rows = [];
        let failed = null;
        for (const boss of bosses) {
            view.say(`Simulating ${boss} (${rows.length + 1} of ${bosses.length})...`);
            const row = { boss };
            rows.push(row);
            try {
                row.profile = await view.ask('read', { player, boss, same: view.sameItems() }, { first: true });
                const run = (profile, options) => view.ask('simulate', { profile, options });
                Object.assign(row, await CHRONICLESIM.overview(row.profile, run, undefined, (view.model(boss) || { away: [] }).away[1]));
            }
            catch (e) {
                row.error = e.message;
                if (!view.workers) { failed = e; break; } // the workers stopped, so the other bosses would fail too
            }
            view.showAll(player, rows, bosses.length);
        }
        if (failed) view.say(failed.message, true);
        else {
            view.raids[player] = rows;
            view.say('');
        }
        view.setBusy(false);
    },

    showAll: function (player, rows, total) {
        var view = this;
        const n = view.number, percent = x => (100 * x).toFixed(0) + '%';
        const mean = list => list.length ? percent(list.reduce((a, b) => a + b, 0) / list.length) : '-';
        const ofSim = [], ofTop = [];
        let unsure = false;
        const table = view.table('raidtable', [['Boss', player, 'Sim, perfect play', 'Top 100, middle', '% of sim', '% of top 100', 'Sunders', 'Battle Shout', 'Fix first']], rows.map(row => {
            if (row.error) return [row.boss, { text: row.error, span: 8 }];
            const { dps } = row.profile.actual, model = view.model(row.boss), top = model && CHRONICLESIM.middle(model.dps);
            const { unreliable } = row.profile.setup;
            unsure = unsure || unreliable;
            if (!unreliable) ofSim.push(dps / row.perfect.dps);
            if (top) ofTop.push(dps / top);
            const [first] = row.losses;
            return [row.boss, n(dps), n(row.perfect.dps) + (unreliable ? '*' : ''), top ? n(top) : '-', percent(dps / row.perfect.dps) + (unreliable ? '*' : ''),
                top ? percent(dps / top) : '-', `${row.profile.sunder.used} of ${row.profile.sunder.raid}`, percent(row.profile.shout.uptime), unreliable ? '-' : first ? `${first.what} (+${n(first.dps)} DPS)` : 'Nothing big: the rest is luck'];
        }).concat([['Average', '', '', '', mean(ofSim), mean(ofTop), '', mean(rows.filter(r => !r.error).map(r => r.profile.shout.uptime)), '']]));
        table.find('tbody tr').last().addClass('actual');
        table.find('tbody tr').not(':last').find('td:first-child').each(function () {
            const boss = $(this).text();
            $(this).empty().append($('<button type="button" class="js-boss">').text(boss).prop('disabled', rows.length < total));
        });
        view.result.empty().append(
            $('<h2>').text(`${player}: all bosses`),
            $('<article>').append($('<label>').text('Whole raid'), $('<div class="scroll">').append(table),
                $('<p class="small">').text('DPS on the boss only, without adds. Perfect play has the same time away from the boss as the warrior did. ' +
                    'Sunders: by this warrior, of all by warriors. Battle Shout: about how long it was up, whoever in the group cast it. Click a boss for the details.' + (unsure ? " * Several of the warrior's items aren't in the sim, so its DPS is too low there. Left out of the average." : ''))));
    },

    // What to fix first, for one boss
    fixes: function (profile, losses) {
        var view = this;
        if (!losses.length) return [$('<p>').text(`Nothing big: ${profile.player} played this close to perfect, and the rest is luck.`)];
        const rows = losses.slice(0, 5).map(({ what, dps, why }, i) => [`${i + 1}. ${what}`, `+${view.number(dps)} DPS`, why]);
        return [view.table('reasons', [['', 'Worth about', '']], rows),
            $('<p class="small">').text("Each line is counted alone, with everything else played perfectly. They overlap, so they don't add up. Time away counts only beyond what is usual for the top 100.")];
    },

    number: x => Math.round(x).toLocaleString('en-US'),

    // Names come from the log, so everything is added as text, never as HTML
    table: function (className, head, rows) {
        const cells = (list, tag) => $('<tr>').append(list.map(c => $(`<${tag}>`).text(c.text === undefined ? c : c.text).attr('colspan', c.span || null)));
        return $('<table>').addClass(className).append(
            $('<thead>').append(head.map(row => cells(row, 'th'))),
            $('<tbody>').append(rows.map(row => cells(row, 'td'))));
    },

    top100: function (profile, perfect, typical, model) {
        var view = this;
        const n = view.number, who = profile.player, { beaten, place, last, rows } = CHRONICLESIM.standing(profile, perfect, model);
        const write = (x, unit) => unit == '%' ? (100 * x).toFixed(0) + '%' : n(x) + unit;
        const lines = [`On the boss, ${who} did more DPS than ${beaten} of ${model.kills} top 100 kills.`,
            place ? `On Chronicle's own list, which counts most adds, this kill would be about number ${place}.` : `It is below Chronicle's top 100, which ends at ${n(last)} DPS.`];
        if (typical) lines.push(`The sim's perfect play with ${who}'s gear and buffs: ${n(perfect.dps)} DPS in this fight, and ${n(typical.dps)} in a typical top 100 kill (${n(model.fight.length)}s boss phase, ${n(model.fight.target.armor)} boss armor left). ${who} really did ${n(profile.actual.dps)}.`);
        const share = x => (100 * x).toFixed(0) + '%';
        return [
            $('<p>').text(lines.join(' ')),
            view.table('top100', [['', who, 'Top 100, middle', 'Top 100, usual range']], rows.map(([what, mine, [low, middle, high], unit]) =>
                [what, write(mine, unit), write(middle, unit), `${write(low, unit)} to ${write(high, unit)}`])),
            $('<p class="small">').text(`Of the top warriors, ${share(model.deathwish)} used Death Wish on the kill, ${share(model.recklessness)} Recklessness and ${share(model.ragepotion)} a Mighty Rage Potion. ` +
                `From ${model.kills} top 100 kills in ${model.logs} raids (${fights_date}). ` +
                "Everyone's place there is their best run, so luck helped, and they can beat the sim's average perfect play."),
        ];
    },

    show: function (profile, { perfect, always, own, reaction, typical, losses, support }, model) {
        var view = this;
        const n = view.number, actual = profile.actual, who = profile.player;
        const percent = x => (100 * x).toFixed(0) + '%';
        const article = (title, ...content) => $('<article>').append($('<label>').text(title), content);
        const p = (text, className) => $('<p>').text(text).addClass(className || '');
        const out = view.result.empty();

        const cut = 'Only the boss counts here: damage to adds and time when nobody could attack the boss are left out.';
        out.append($('<h2>').text(`${who} on ${profile.boss}: ${percent(actual.dps / perfect.dps)} of perfect play`));
        if (profile.setup.unreliable)
            out.append(p(`Don't trust this result: ${profile.setup.unknown.length} of ${who}'s items aren't in the sim, so the sim's DPS is far too low.`, 'warning'));

        const usual = r => `${n(r.low)} to ${n(r.high)}`;
        const summary = view.table('summary', [['', 'DPS', 'Usual range', '% of perfect']], [
            ['Perfect play, never away from the boss', n(always.dps), usual(always), percent(always.dps / perfect.dps)],
            ['Perfect play, same time away', n(perfect.dps), usual(perfect), '100%'],
            [`Sim at ${who}'s pace`, n(own.dps), usual(own), percent(own.dps / perfect.dps)],
            [`${who} in the log`, n(actual.dps), '', percent(actual.dps / perfect.dps)],
        ]);
        summary.find('tbody tr').last().addClass('actual');
        const out100 = model && view.top100(profile, perfect, typical, model);

        const signed = x => (Math.round(x) > 0 ? '+' : Math.round(x) < 0 ? '-' : '') + n(Math.abs(x)) + ' DPS';
        const pressed = CHRONICLE.buttons(actual.rows), away = profile.length - profile.active;
        const reasons = view.table('reasons', [['Where the difference comes from', '', '']], [
            ['Time away from the boss', signed(perfect.dps - always.dps), `${n(away)} of ${n(profile.length)} seconds`],
            ['Speed and unused cooldowns', signed(own.dps - perfect.dps), `${pressed} button presses, perfect play ${n(CHRONICLE.buttons(perfect.rows))}` + (reaction ? `; abilities about ${(reaction / 1000).toFixed(1)}s late` : '')],
            ['Time without Battle Shout', signed(-support.shout.lost), `it was up about ${percent(profile.shout.uptime)} of the time`],
            ['Luck and everything else', signed(actual.dps - own.dps + support.shout.lost), `better than ${percent(own.beaten)} of simulated fights at that pace`],
        ]);
        out.append(article('DPS', summary, reasons));
        if (!profile.setup.unreliable) out.append(article('What to fix first', ...view.fixes(profile, losses)));
        out.append(article('Sunder Armor and Battle Shout', view.table('reasons', [['', '', '']], CHRONICLESIM.supportRows(profile, support, model))));
        if (out100) out.append(article('Compared with the top 100 warriors on this boss', ...out100));

        const count = x => x.toFixed(1).replace(/\.0$/, ''), or = (x, f) => x === null ? '-' : f(x);
        const pair = (row, f) => [f(row.log), f(row.sim)];
        const rows = CHRONICLESIM.table(profile, perfect).map(row => [row.name, ...pair(row, r => n(r.damage)),
            ...(row.damageOnly ? Array(8).fill('') : [
                ...pair(row, r => count(r.count)), ...pair(row, r => or(r.hit, n)),
                ...pair(row, r => or(r.crit, percent)), ...pair(row, r => or(r.missed, percent)),
            ])]);
        const groups = ['Damage', 'Number', 'Average hit', 'Crit', 'Miss or dodge'];
        out.append(article('Abilities compared with perfect play', $('<div class="scroll">').append(
            view.table('abilities', [['', ...groups.map(text => ({ text, span: 2 }))], ['', ...groups.flatMap(() => ['Log', 'Sim'])]], rows))));

        const { target, buffs } = profile;
        const notes = [cut, `Boss armor ${n(target.basearmor)}, ${n(target.armor)} left on average after debuffs.`];
        if (buffs.haste >= 0.05 || buffs.crit >= 0.05) notes.push(`From other players: ${buffs.haste.toFixed(1)}% haste and ${buffs.crit.toFixed(1)}% crit on average.`);
        if (target.hemorrhage >= 0.005) notes.push(`Hemorrhage was up ${percent(target.hemorrhage)} of the time.`);
        const taken = profile.taken.reduce((sum, [, amount]) => sum + amount, 0);
        if (taken) notes.push(`${who} took ${n(taken)} damage, and the sim gets the rage from it too.`);
        out.append(article('Notes', $('<ul>').append(notes.concat(profile.rotation.notes, profile.warnings).map(text => $('<li>').text(text)))));
    },
};
