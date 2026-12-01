const fs = require('fs');
const readline = require('readline');
const { ipToInt } = require('./ip');

async function main() {
  const t0 = Date.now();
  const rl = readline.createInterface({
    input: fs.createReadStream(process.argv[2] || 'sorted.txt', { highWaterMark: 1024 * 1024 }),
    crlfDelay: Infinity,
  });

  let prev = -1, count = 0;
  const first = [], last = [];

  for await (const line of rl) {
    if (!line) continue;
    const val = ipToInt(line);
    if (prev !== -1 && val < prev) { console.error(count + 1, line); process.exit(1); }
    prev = val;
    count++;
    if (first.length < 5) first.push(line);
    last.push(line);
    if (last.length > 5) last.shift();
  }

  console.log('OK', count, ((Date.now() - t0) / 1000).toFixed(2) + 's');
  console.log(first.join(', '));
  console.log(last.join(', '));
}

main();
