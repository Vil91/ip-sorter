const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const { intToIp, parseIps } = require('./ip');

if (isMainThread) {
  const inFile = process.argv[2] || 'ips.txt';
  const outFile = process.argv[3] || 'sorted.txt';
  const chunkMb = Number(process.argv[4]) || 16;

  const cpu = os.cpus().length;
  const chunkSize = Math.max(1024, Math.floor(chunkMb * 1024 * 1024));
  const maxFiles = 64;
  const tmpDir = 'tmp_sort';

  function runWorker(chunk, tempFile) {
    return new Promise((resolve, reject) => {
      const w = new Worker(__filename, {
        workerData: { chunk, tempFile },
      });
      w.on('message', resolve);
      w.on('error', reject);
    });
  }

  function openReader(filePath) {
    const r = {
      fd: fs.openSync(filePath, 'r'),
      buf: Buffer.alloc(64 * 1024),
      nums: null,
      pos: 0,
      len: 0,
      done: false,
    };
    r.nums = new Uint32Array(r.buf.buffer, r.buf.byteOffset, r.buf.length / 4);
    readNext(r);
    return r;
  }

  function readNext(r) {
    const n = fs.readSync(r.fd, r.buf, 0, r.buf.length, null);
    if (n === 0) {
      r.done = true;
      r.len = 0;
    } else {
      r.pos = 0;
      r.len = n / 4;
    }
  }

  async function splitChunks() {
    const size = fs.statSync(inFile).size;
    const fd = fs.openSync(inFile, 'r');

    const files = [];
    let total = 0;
    let offset = 0;
    let idx = 0;
    let rest = Buffer.alloc(0);

    while (offset < size) {
      const jobs = [];

      for (let i = 0; i < cpu && offset < size; i++) {
        const take = Math.min(chunkSize, size - offset);
        const buf = Buffer.alloc(rest.length + take);

        if (rest.length > 0) rest.copy(buf, 0);
        const n = fs.readSync(fd, buf, rest.length, take, offset);
        offset += n;

        const len = rest.length + n;
        let end = len;

        if (offset < size) {
          const nl = buf.lastIndexOf(10, len - 1);
          end = nl + 1;
          rest = Buffer.from(buf.subarray(end, len));
        } else {
          rest = Buffer.alloc(0);
        }

        const tempFile = path.join(tmpDir, `c_${idx++}.bin`);
        jobs.push(runWorker(buf.subarray(0, end), tempFile));
      }

      const res = await Promise.all(jobs);
      for (const r of res) {
        files.push(r.tempFile);
        total += r.count;
      }
    }

    fs.closeSync(fd);
    return { files, total };
  }

  function mergeToBin(files, target) {
    const readers = files.map(openReader);
    const out = fs.openSync(target, 'w');
    const buf = Buffer.alloc(1024 * 1024);
    const nums = new Uint32Array(buf.buffer, buf.byteOffset, buf.length / 4);
    let pos = 0;

    try {
      while (true) {
        let minIdx = -1;
        let minVal = 0;

        for (let i = 0; i < readers.length; i++) {
          if (readers[i].done) continue;
          const v = readers[i].nums[readers[i].pos];
          if (minIdx === -1 || v < minVal) {
            minVal = v;
            minIdx = i;
          }
        }

        if (minIdx === -1) break;

        nums[pos++] = minVal;
        readers[minIdx].pos++;
        if (readers[minIdx].pos >= readers[minIdx].len) {
          readNext(readers[minIdx]);
        }

        if (pos >= nums.length) {
          fs.writeSync(out, buf, 0, pos * 4);
          pos = 0;
        }
      }

      if (pos > 0) {
        fs.writeSync(out, buf, 0, pos * 4);
      }
    } finally {
      fs.closeSync(out);
      for (const r of readers) fs.closeSync(r.fd);
    }
  }

  function mergeToTxt(files) {
    const readers = files.map(openReader);
    const out = fs.openSync(outFile, 'w');
    const buf = Buffer.alloc(1024 * 1024);
    let pos = 0;
    let count = 0;

    try {
      while (true) {
        let minIdx = -1;
        let minVal = 0;

        for (let i = 0; i < readers.length; i++) {
          if (readers[i].done) continue;
          const v = readers[i].nums[readers[i].pos];
          if (minIdx === -1 || v < minVal) {
            minVal = v;
            minIdx = i;
          }
        }

        if (minIdx === -1) break;

        pos += buf.write(intToIp(minVal) + '\n', pos);
        count++;

        readers[minIdx].pos++;
        if (readers[minIdx].pos >= readers[minIdx].len) {
          readNext(readers[minIdx]);
        }

        if (pos >= buf.length - 20) {
          fs.writeSync(out, buf, 0, pos);
          pos = 0;
        }
      }

      if (pos > 0) {
        fs.writeSync(out, buf, 0, pos);
      }
    } finally {
      fs.closeSync(out);
      for (const r of readers) fs.closeSync(r.fd);
    }

    return count;
  }

  async function main() {
    const t0 = Date.now();
    fs.mkdirSync(tmpDir, { recursive: true });

    try {
      let { files, total } = await splitChunks();
      let step = 0;

      while (files.length > maxFiles) {
        step++;
        const next = [];
        for (let i = 0; i < files.length; i += maxFiles) {
          const group = files.slice(i, i + maxFiles);
          if (group.length === 1) {
            next.push(group[0]);
            continue;
          }
          const bin = path.join(tmpDir, `m_${step}_${i}.bin`);
          mergeToBin(group, bin);
          for (const f of group) fs.unlinkSync(f);
          next.push(bin);
        }
        files = next;
      }

      const count = mergeToTxt(files);
      const sec = ((Date.now() - t0) / 1000).toFixed(2);
      console.log(outFile, `${count}/${total}`, sec + 's');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  const { chunk, tempFile } = workerData;
  const nums = parseIps(chunk);
  nums.sort();

  fs.writeFileSync(tempFile, Buffer.from(nums.buffer, 0, nums.byteLength));
  parentPort.postMessage({ tempFile, count: nums.length });
}
