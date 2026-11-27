// Offline unit tests for lib/links.js (runs in <100 ms via Node).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('../lib/links.js', import.meta.url), 'utf8');
const ctx = vm.createContext({ URL, TextDecoder, Uint8Array, atob, decodeURIComponent });
const { msfCleanOnce, msfCleanFully, msfCleanFullyWithNotes } = vm.runInContext(
  code + '\n;({ msfCleanOnce, msfCleanFully, msfCleanFullyWithNotes });',
  ctx,
  { filename: 'lib/links.js' },
);
const ALL = { unwrapRedirects: true, unwrapAmp: true, cleanParams: true };

// 1. Tracking parameters (global + site-specific + prefixes + raw encoding preserved + empty & segments)
assert.equal(
  msfCleanFully('https://example.com/p?a=1+2&utm_source=x&fbclid=abc&&b=3%204'),
  'https://example.com/p?a=1+2&b=3%204',
);
assert.equal(
  msfCleanFully('https://www.instagram.com/p/abc/?img_index=2&ig_rid=123'),
  'https://www.instagram.com/p/abc/?img_index=2',
);
assert.equal(
  msfCleanFully('https://www.linkedin.com/in/test/?TrackingId=abc&trk=xyz&page=1'),
  'https://www.linkedin.com/in/test/?page=1',
);

// 2. Redirect unwrapping + Google/Amazon allowlist against lookalikes
assert.equal(
  msfCleanFully('https://www.google.com/url?q=https%3A%2F%2Fexample.com%2F%3Futm_medium%3Demail'),
  'https://example.com/',
);
assert.equal(
  msfCleanFully('https://www.google.cat/url?q=https%3A%2F%2Fexample.com%2F'),
  'https://example.com/',
);
assert.equal(
  msfCleanFully('https://www.google.com.de/url?q=https%3A%2F%2Fexample.com%2F'),
  'https://www.google.com.de/url?q=https%3A%2F%2Fexample.com%2F',
);
assert.equal(
  msfCleanFully('https://www.google.co.uk/imgres?imgrefurl=https%3A%2F%2Fexample.com%2Fpic'),
  'https://example.com/pic',
);
const bingPayload = 'a1' + Buffer.from('https://example.com/hi?utm_source=bing').toString('base64url');
assert.equal(
  msfCleanFully(`https://www.bing.com/ck/a?u=${bingPayload}`),
  'https://example.com/hi',
);

// 3. AMP unwrapping
assert.equal(
  msfCleanFully('https://www.google.com/amp/s/example.com/news/1?utm_campaign=amp#top'),
  'https://example.com/news/1#top',
);

// 4. Userinfo phishing stripping
{
  const res = msfCleanFullyWithNotes('https://paypal.com@evil.example/login?utm_source=phish', ALL);
  assert.equal(res.url, 'https://evil.example/login');
  assert.deepEqual([...res.notes], ['Removed hidden login in link', 'Removed utm_source']);
}
{
  const res = msfCleanFullyWithNotes('https://user:secret@evil.example/path', ALL);
  assert.equal(res.url, 'https://evil.example/path');
  assert.deepEqual([...res.notes], ['Removed hidden login in link']);
}
{
  const res = msfCleanOnce('https://user:pass@example.com/', { unwrapRedirects: false, unwrapAmp: false, cleanParams: false });
  assert.equal(res, null);
}

// 5. Respecting user link-cleaning switches in msfCleanFullyWithNotes
{
  const raw = 'https://www.google.com/url?q=https%3A%2F%2Fexample.com%2F&utm_source=x';
  const res = msfCleanFullyWithNotes(raw, { unwrapRedirects: false, unwrapAmp: true, cleanParams: true });
  assert.equal(res.url, 'https://www.google.com/url?q=https%3A%2F%2Fexample.com%2F');
  assert.deepEqual([...res.notes], ['Removed utm_source']);
}

console.log('test_links.mjs: all assertions passed');
