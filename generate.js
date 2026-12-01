const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

if (isMainThread) {
  const sizeMb = Number(process.argv[2]) || 200;
  const outFile = process.argv[3] || 'ips.txt';
  const cpu = os.cpus().length;
  const tmp = 'tmp_gen';

  async function main() {
    const t0 = Date.now();
    fs.mkdirSync(tmp, { recursive: true });
    const partBytes = Math.ceil((sizeMb * 1024 * 1024) / cpu);

    const parts = Array.from({ length: cpu }, (_, i) => path.join(tmp, `p_${i}.txt`));
    const res = await Promise.all(parts.map((file) => new Promise((ok, err) => {
      const w = new Worker(__filename, { workerData: { file, bytes: partBytes } });
      w.on('message', ok);
      w.on('error', err);
    })));

    const out = fs.openSync(outFile, 'w');
    const buf = Buffer.alloc(4 * 1024 * 1024);
    for (const f of parts) {
      const fd = fs.openSync(f, 'r');
      for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0; ) {
        fs.writeSync(out, buf, 0, n);
      }
      fs.closeSync(fd);
    }
    fs.closeSync(out);
    fs.rmSync(tmp, { recursive: true, force: true });

    const count = res.reduce((s, r) => s + r.count, 0);
    const mb = (res.reduce((s, r) => s + r.written, 0) / 1024 / 1024).toFixed(1);
    console.log(outFile, count, mb + 'MB', ((Date.now() - t0) / 1000).toFixed(2) + 's');
  }

  main();
} else {
  const { file, bytes } = workerData;
  const fd = fs.openSync(file, 'w');
  const buf = Buffer.alloc(1024 * 1024);
  let written = 0, count = 0, pos = 0;
  const r256 = () => Math.floor(Math.random() * 256);

  while (written < bytes) {
    pos += buf.write(`${r256()}.${r256()}.${r256()}.${r256()}\n`, pos);
    count++;
    if (pos >= buf.length - 20) {
      fs.writeSync(fd, buf, 0, pos);
      written += pos;
      pos = 0;
    }
  }
  if (pos > 0) { fs.writeSync(fd, buf, 0, pos); written += pos; }
  fs.closeSync(fd);
  parentPort.postMessage({ count, written });
}
