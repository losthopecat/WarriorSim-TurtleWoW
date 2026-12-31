# WarriorSim-TurtleWoW
A webapp to simulate how DPS Warrior performs with different gear, buffs, rotations, and talents.

This version is forked from [Thrunk112/WarriorSim-TurtleWoW](https://github.com/Thrunk112/WarriorSim-TurtleWoW), which was forked from [GuybrushGit/WarriorSim](https://github.com/GuybrushGit/WarriorSim).

The latest commit of the original Turtle WoW version is up live here:
https://thrunk112.github.io/WarriorSim-TurtleWoW/

That page doesn't have the changes below.

## Changes and features added by losthopecat

### Compare Log
Compare a warrior in a raid log from [Chronicle Classic (Octo)](https://octo.chronicleclassic.com) with the sim. Click **COMPARE LOG**, paste the raid link, and pick a warrior and a boss.

- Sets up the sim from the log: gear, enchants, talents, buffs, fight length, boss armor and time away from the boss.
- Counts the boss only, not adds.
- Compares the warrior's DPS with the sim's perfect play and with the top 100 warriors on that boss.
- Shows where the difference comes from, and what to fix first with a DPS estimate for each.
- Shows Sunder Armor counts, Battle Shout uptime, and what they were worth.
- **ALL BOSSES** shows the whole raid in one table.
- Lets you pick the real item when the log has one the sim doesn't know, such as a transmogrified item.

### Top 100 boss models
Models for 20 bosses in Molten Core and Blackwing Lair, made from about 1,900 top 100 warrior kills on Octo. They cover fight length, time away from the boss, boss armor, cooldown use and typical DPS.

### Gear
- 87 items added, including Partisan's weapons, fire resist gear such as Onyxia Scale Cloak, and trinkets such as Battle Standard of the Broodcommander.
- The Highlander's Resolution set bonus.

### Sim fixes
- More than two attack procs from gear now work together.
- Blood Fury can be used more than once per fight, and Perception now works.
- Arms of Thaurissan: every extra attack restarts the haste buff.
- Two-handed weapon skill from talents is applied correctly.
- Maximum DPS in the results is no longer reported too low.

### Tests and tools
- Automated tests: `npm test`.
- Command line tools to compare a log and to rebuild the boss models. [See here.](CONTRIBUTING.md#comparing-a-raid-log-with-the-sim)

## Self-hosting and Contributing

[See here.](CONTRIBUTING.md)

AI assistance was used to create/update this.
