const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const { intToIp, parseIps } = require('./ip');

if (isMainThread) {
  const inFile = process.argv[2] || 'ips.txt';
  const outFile = process.argv[3] || 'sorted.txt';
  const chunkSize = Math.max(1024, Math.floor((Number(process.argv[4]) || 16) * 1024 * 1024));
  const cpu = os.cpus().length;
  const maxFiles = 64;
  const tmp = 'tmp_sort';

  function openReader(file) {
    const buf = Buffer.alloc(64 * 1024);
    const r = {
      fd: fs.openSync(file, 'r'),
      buf,
      nums: new Uint32Array(buf.buffer, buf.byteOffset, buf.length / 4),
      pos: 0,
      len: 0,
      done: false,
    };
    readNext(r);
    return r;
  }

  function readNext(r) {
    const n = fs.readSync(r.fd, r.buf, 0, r.buf.length, null);
    r.done = n === 0;
    r.pos = 0;
    r.len = n / 4;
  }

  async function splitChunks() {
    const size = fs.statSync(inFile).size;
    const fd = fs.openSync(inFile, 'r');
    const files = [];
    let total = 0, offset = 0, idx = 0, rest = Buffer.alloc(0);

    while (offset < size) {
      const jobs = [];
      for (let i = 0; i < cpu && offset < size; i++) {
        const take = Math.min(chunkSize, size - offset);
        const buf = Buffer.alloc(rest.length + take);
        if (rest.length) rest.copy(buf, 0);
        const n = fs.readSync(fd, buf, rest.length, take, offset);
        offset += n;

        const len = rest.length + n;
        const end = offset < size ? buf.lastIndexOf(10, len - 1) + 1 : len;
        rest = offset < size ? Buffer.from(buf.subarray(end, len)) : Buffer.alloc(0);

        const tempFile = path.join(tmp, `c_${idx++}.bin`);
        jobs.push(new Promise((ok, err) => {
          const w = new Worker(__filename, { workerData: { chunk: buf.subarray(0, end), tempFile } });
          w.on('message', ok);
          w.on('error', err);
        }));
      }
      for (const r of await Promise.all(jobs)) {
        files.push(r.tempFile);
        total += r.count;
      }
    }
    fs.closeSync(fd);
    return { files, total };
  }

  function merge(files, target, asText) {
    const readers = files.map(openReader);
    const out = fs.openSync(target, 'w');
    const buf = Buffer.alloc(1024 * 1024);
    const nums = new Uint32Array(buf.buffer, buf.byteOffset, buf.length / 4);
    let pos = 0, count = 0;

    try {
      while (true) {
        let minIdx = -1, minVal = 0;
        for (let i = 0; i < readers.length; i++) {
          if (readers[i].done) continue;
          const v = readers[i].nums[readers[i].pos];
          if (minIdx === -1 || v < minVal) { minVal = v; minIdx = i; }
        }
        if (minIdx === -1) break;

        if (asText) {
          pos += buf.write(intToIp(minVal) + '\n', pos);
          if (pos >= buf.length - 20) { fs.writeSync(out, buf, 0, pos); pos = 0; }
        } else {
          nums[pos++] = minVal;
          if (pos >= nums.length) { fs.writeSync(out, buf, 0, pos * 4); pos = 0; }
        }

        count++;
        readers[minIdx].pos++;
        if (readers[minIdx].pos >= readers[minIdx].len) readNext(readers[minIdx]);
      }
      if (pos > 0) fs.writeSync(out, buf, 0, asText ? pos : pos * 4);
    } finally {
      fs.closeSync(out);
      for (const r of readers) fs.closeSync(r.fd);
    }
    return count;
  }

  async function main() {
    const t0 = Date.now();
    fs.mkdirSync(tmp, { recursive: true });
    try {
      let { files, total } = await splitChunks();
      for (let step = 1; files.length > maxFiles; step++) {
        const next = [];
        for (let i = 0; i < files.length; i += maxFiles) {
          const group = files.slice(i, i + maxFiles);
          if (group.length === 1) { next.push(group[0]); continue; }
          const bin = path.join(tmp, `m_${step}_${i}.bin`);
          merge(group, bin, false);
          for (const f of group) fs.unlinkSync(f);
          next.push(bin);
        }
        files = next;
      }
      const count = merge(files, outFile, true);
      console.log(outFile, `${count}/${total}`, ((Date.now() - t0) / 1000).toFixed(2) + 's');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  main();
} else {
  const { chunk, tempFile } = workerData;
  const nums = parseIps(chunk);
  nums.sort();
  fs.writeFileSync(tempFile, Buffer.from(nums.buffer, 0, nums.byteLength));
  parentPort.postMessage({ tempFile, count: nums.length });
}
