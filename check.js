const fs = require('fs');
const readline = require('readline');
const { ipToInt } = require('./ip');

const file = process.argv[2] || 'sorted.txt';

async function main() {
  const t0 = Date.now();
  const rl = readline.createInterface({
    input: fs.createReadStream(file, { highWaterMark: 1024 * 1024 }),
    crlfDelay: Infinity,
  });

  let prev = -1;
  let count = 0;
  const first = [];
  const last = [];

  for await (const line of rl) {
    if (!line) continue;
    const val = ipToInt(line);

    if (prev !== -1 && val < prev) {
      console.error(count + 1, line);
      process.exit(1);
    }

    prev = val;
    count++;
    if (first.length < 5) first.push(line);
    last.push(line);
    if (last.length > 5) last.shift();
  }

  const sec = ((Date.now() - t0) / 1000).toFixed(2);
  console.log('OK', count, sec + 's');
  console.log(first.join(', '));
  console.log(last.join(', '));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
