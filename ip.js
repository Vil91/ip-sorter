function ipToInt(ip) {
  const p = ip.split('.');
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}

function intToIp(n) {
  return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}

function parseIps(buf) {
  const arr = new Uint32Array(Math.ceil(buf.length / 7) + 1);
  let k = 0, num = 0, cur = 0, has = false;

  for (let i = 0; i < buf.length; i++) {
    const ch = buf[i];
    if (ch >= 48 && ch <= 57) { cur = cur * 10 + (ch - 48); has = true; }
    else if (ch === 46) { num = (num << 8) | cur; cur = 0; }
    else if (ch === 10 && has) {
      arr[k++] = ((num << 8) | cur) >>> 0;
      num = cur = 0;
      has = false;
    }
  }
  if (has) arr[k++] = ((num << 8) | cur) >>> 0;
  return arr.subarray(0, k);
}

module.exports = { ipToInt, intToIp, parseIps };
