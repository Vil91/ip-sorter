const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

if (isMainThread) {
  const sizeMb = Number(process.argv[2]) || 200;
  const outFile = process.argv[3] || 'ips.txt';
  const cpu = os.cpus().length;
  const totalBytes = sizeMb * 1024 * 1024;
  const tmpDir = 'tmp_gen';

  function runWorker(file, bytes) {
    return new Promise((resolve, reject) => {
      const w = new Worker(__filename, {
        workerData: { file, bytes },
      });
      w.on('message', resolve);
      w.on('error', reject);
    });
  }

  function joinFiles(parts, target) {
    const out = fs.openSync(target, 'w');
    const buf = Buffer.alloc(4 * 1024 * 1024);

    for (const f of parts) {
      const fd = fs.openSync(f, 'r');
      let n;
      while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
        fs.writeSync(out, buf, 0, n);
      }
      fs.closeSync(fd);
    }

    fs.closeSync(out);
  }

  async function main() {
    const t0 = Date.now();
    fs.mkdirSync(tmpDir, { recursive: true });

    const partBytes = Math.ceil(totalBytes / cpu);
    const parts = [];
    const jobs = [];

    for (let i = 0; i < cpu; i++) {
      const f = path.join(tmpDir, `p_${i}.txt`);
      parts.push(f);
      jobs.push(runWorker(f, partBytes));
    }

    const res = await Promise.all(jobs);
    joinFiles(parts, outFile);
    fs.rmSync(tmpDir, { recursive: true, force: true });

    let count = 0;
    let bytes = 0;
    for (const r of res) {
      count += r.count;
      bytes += r.written;
    }

    const sec = ((Date.now() - t0) / 1000).toFixed(2);
    const mb = (bytes / 1024 / 1024).toFixed(1);
    console.log(outFile, count, mb + 'MB', sec + 's');
  }

  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  const { file, bytes } = workerData;
  const fd = fs.openSync(file, 'w');
  const buf = Buffer.alloc(1024 * 1024);

  let written = 0;
  let count = 0;
  let pos = 0;

  while (written < bytes) {
    const a = Math.floor(Math.random() * 256);
    const b = Math.floor(Math.random() * 256);
    const c = Math.floor(Math.random() * 256);
    const d = Math.floor(Math.random() * 256);

    pos += buf.write(`${a}.${b}.${c}.${d}\n`, pos);
    count++;

    if (pos >= buf.length - 20) {
      fs.writeSync(fd, buf, 0, pos);
      written += pos;
      pos = 0;
    }
  }

  if (pos > 0) {
    fs.writeSync(fd, buf, 0, pos);
    written += pos;
  }

  fs.closeSync(fd);
  parentPort.postMessage({ count, written });
}
