Setting up development environment
==================================
You need a current LTS version of [Node.js](https://nodejs.org/) (tested with Node 24). Gulp and the other tools are installed by `npm install`.

Install webapp (first time):
```bash
git clone https://github.com/Thrunk112/WarriorSim-TurtleWoW.git
cd WarriorSim-TurtleWoW
npm install
```

Run webapp (every time):
```bash
npm run dev
```
This serves the sim at http://localhost:3000/turtle.html and rebuilds when you edit files in `js/` or `scss/`. Refresh the page to see changes.

The web page loads the files in `dist/`, not `js/`. After making changes, rebuild `dist/`, then run the tests:
```bash
npm run dist
npm test
```
`npm test` checks the item data (duplicate IDs, mismatched mainhand/offhand copies, broken sets) and the sim engine, using both `js/` and `dist/`.

`npm run dps` prints the DPS of the built-in presets, which is handy for comparing before and after a change.

Commit the rebuilt `dist/` files along with your changes.

## Adding Items

gear/index.html has automated tools for wowhead.

### Manually

Open the `js/data/gear_turtle.js` file in your dev envorionment, or just the github web editor.

Example entry:
```
    {
      "name": "Sacrificial Gauntlets",
      "ac": 441,
      "crit": 1,
      "hit": 1,
      "str": 19,
      "source": "ZG",
      "phase": 4,
      "id": 22714,
      "i": 68,
      "q": 3,
    },
```
DPS Stats (`str`, `agi`, `crit`, `hit`, `ap`, `arp`, `haste`) are simply added as such.

Stamina as `sta` and Armor as `ac` placed at the top below name.

For source, check the Sim's UI for exact names used, including the raids like `BWL`, worldbosses by name `Kazzak`, and `Dungeon` `Crafting` `Quest` `PvP` or `Other`.

Phase relates to the 2019 classic phase the item came out in. We might deprecate this, but for now all new TWoW items should be marked phase 7.

`id`: The Item ID can be found via the Web DB, or ingame with this addon https://github.com/cyaohiri/ItemIDTooltip, or pfUI's Show Item ID option. All IDs must be unique per gear slot, or the Sim will bug out!

`i`: The Item Level can be found via the Web DB. For all items under 59, the iLvl will be the item's required level plus 5. Omit this entire line if unknown.

`q`: The quality of the item: 2 for green, 3 for blue, 4 for purple, 5 for legendary.

#### Sections

Please add new Turtle WoW items to the top of a section, underneath the opening `[` of the gear slot, and Blizzard items at the bottom, before the closing `]`.

Some sections are duplicated. Finger1 and Finger2, Trinket1 and Trinket2, these should always be exact duplicates! The users can figure out ingame which items are unique, the sim won't handhold someone selecting 2 same unique rings.

The Mainhand and Offhand section are mostly duplicates, but there are some Mainhand- and Offhand-only weapons, and only exist in these gear sections. These also need `"Mainhand": true,` and `"offhand": true,` respectively added to their data.

#### Weapons

These have a few more entires:
```
      "mindmg": 54,
      "maxdmg": 101,
      "speed": 1.5,
      "type": "Sword",
```
Types are `"Sword"` `"Axe"` `"Mace"` `"Dagger"` `"Polearm"` `"Fist"`

In case of those weapons that have "+ 16 - 30 Nature Damage" like Thunderfury, simply add this spell damage to the mindmg and maxdmg. We know this is inaccurate.

#### Weapon Skill

##### If there's only one type of skill on gear, add it like this: 

```
      "skill": 7,
      "type": "2H Axe",
```

(Do not specify 2H for Polearms and 1H for Daggers, its assumed)

##### If there is both 1H+2H skill of the same type on gear and nothing else, add it like this:
```
      "skill": 7,
      "type": "Axe",
```

##### If there are multiple types of various skills on gear or weapons, add it like this:
```
      "type": "1H Sword/Axe/Dagger",
      "skills": {
        "2": 7,
        "11": 7,
        "13": 7
      }
```
To find which of these skill IDs correspond to which type of weapon, go to the `js/classes/weapon.js` file and look at the first table of `WEAPONTYPE =`. Note that the Only-1H and Only-2H variants of sword axe and mace skill are marked as such. Fist Skill and Unarmed skill are the same in both the sim and in-game.

#### Resist Gear
One resist line:
```
      "resist": {
        "fire": 10,
      },
```
Multiple:
```
      "resist": {
        "fire": 10,
        "nature": 10,
        "arcane": 10,
        "frost": 15,
        "shadow": 5,
      },
```

If the item has pretty shitty DPS stats and would only ever be used as part of a resist set, add a `"subsource": "fire",` above the `"resist"` line. This item will not show up unless the user specifically enables the school of resist gear in the settings... so don't put this subsource line on otherwise good items.

## Comparing a raid log with the sim

`tools/compare-log.js` sets up the sim like a warrior in a Chronicle log (gear, enchants, talents, buffs, fight length) and compares the two.

```
python3 chronicle_export.py https://octo.chronicleclassic.com/instances/<id> --out raidlog_new
node tools/compare-log.js raidlog_new                      # lists warriors and bosses
node tools/compare-log.js raidlog_new <player> "<boss>"
```

The sim page does the same under **Compare Log**, straight from a raid link (Octo only).

- `js/chronicle-log.js` downloads and decodes a log.
- `js/chronicle.js` translates it into sim settings.
- `js/chronicle-sim.js` runs the comparison: perfect play, the same with the warrior's time away from the boss, and at the warrior's own pace. It also works out what to fix first.
- `js/compare-worker.js` and `js/compare.js` are the page's worker and panel.
- `js/data/fights_octo.js` has the top 100 warriors per boss. `tools/fight-models.js` makes it; refresh it now and then:

```
node tools/fight-models.js download toplogs    # about 750 logs, 3 GB, 80 minutes; run it again to carry on where it stopped
node tools/fight-models.js build toplogs       # an hour or more; `build toplogs new` reads only logs added since the last build
npm run dist
```

Anything it can't translate is printed under the table.
