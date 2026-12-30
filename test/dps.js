// Prints the DPS of the built-in presets: npm run dps [iterations]
const { dps } = require('./helpers/load');
const iterations = parseInt(process.argv[2]) || 10000;
for (const [preset, name] of [['preset_dw', 'Dual wield'], ['preset_th', 'Two-hand']]) {
    const r = dps({ preset, iterations });
    console.log(`${name.padEnd(12)} ${r.dps.toFixed(1)} +/- ${r.error.toFixed(1)}`);
}
