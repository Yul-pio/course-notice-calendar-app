import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const htmlFiles = ['index.html', 'timetable.html', 'assignment.html', 'guide.html', 'zhika/index.html'];
const externalPattern = /^(?:https?:|mailto:|tel:|data:|javascript:)/i;

function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function resolveLocalReference(fromFile, rawReference) {
  const reference = rawReference.trim();
  if (!reference || reference.startsWith('#') || externalPattern.test(reference)) return null;

  const clean = reference.split('#')[0].split('?')[0];
  if (!clean) return null;

  let target = clean.startsWith('/')
    ? path.join(root, clean.slice(1))
    : path.resolve(path.dirname(path.join(root, fromFile)), clean);

  if (clean.endsWith('/')) target = path.join(target, 'index.html');
  return target;
}

test('all internal HTML links and assets resolve to files in the repository', () => {
  const missing = [];
  let checked = 0;

  for (const file of htmlFiles) {
    const html = read(file);
    const references = [...html.matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/gi)];
    for (const match of references) {
      const target = resolveLocalReference(file, match[1]);
      if (!target) continue;
      checked += 1;
      if (!fs.existsSync(target)) missing.push(`${file} -> ${match[1]}`);
    }
  }

  assert.ok(checked > 30, `expected to check the site's local references, got ${checked}`);
  assert.deepEqual(missing, [], `missing local references:\n${missing.join('\n')}`);
});

test('published pages include baseline metadata and a main landmark', () => {
  for (const file of htmlFiles) {
    const html = read(file);
    assert.match(html, /<html[^>]+lang=["']zh-CN["']/i, `${file} should declare zh-CN`);
    assert.match(html, /<meta[^>]+name=["']viewport["']/i, `${file} should define a viewport`);
    assert.match(html, /<meta[^>]+name=["']description["'][^>]+content=["'][^"']+["']/i, `${file} should have a description`);
    assert.match(html, /<title>[^<]+<\/title>/i, `${file} should have a non-empty title`);
    assert.match(html, /<main\b/i, `${file} should have a main landmark`);
  }
});

test('README local images exist', () => {
  const readme = read('README.md');
  const images = [...readme.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)]
    .map((match) => match[1].trim().split(/\s+["']/)[0])
    .filter((reference) => !externalPattern.test(reference));

  assert.ok(images.length >= 1, 'README should embed at least one local product screenshot');
  for (const image of images) {
    assert.ok(fs.existsSync(path.resolve(root, image)), `README image is missing: ${image}`);
  }
});
