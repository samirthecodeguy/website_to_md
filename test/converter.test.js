import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import { stripHiddenContent } from '../lib/converter.js';

const promptText = 'Help me create a personalized learning roadmap. '.repeat(200);
const articleText = 'This is the real article body with useful content. '.repeat(80);

const page = `<!DOCTYPE html>
<html>
  <head>
    <title>Test Article</title>
    <style>
      .prompt-modal { display: none; }
      .visible { display: block; }
    </style>
  </head>
  <body>
    <header>Site navigation</header>
    <div class="prompt-modal">
      <p>${promptText}</p>
    </div>
    <article>
      <h1>Real Article</h1>
      <p>${articleText}</p>
      <p>${articleText}</p>
    </article>
  </body>
</html>`;

test('stripHiddenContent removes stylesheet-hidden content before Readability runs', () => {
  const dom = new JSDOM(page, { url: 'https://example.com/doc' });
  const { document } = dom.window;

  stripHiddenContent(document, dom.window);

  assert.equal(document.querySelector('.prompt-modal'), null, 'hidden modal should be removed');
  assert.equal(document.querySelectorAll('style').length, 0, 'style tags should be removed');

  const article = new Readability(document).parse();

  assert.ok(article, 'Readability should extract an article');
  assert.match(article.textContent, /This is the real article body/);
  assert.doesNotMatch(article.textContent, /Help me create a personalized learning roadmap/);
});
