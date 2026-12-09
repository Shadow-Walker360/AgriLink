import { escapeHtml, injectPageMeta } from './serve-web';

const template = `<!doctype html><html><head>
<title>Default title</title>
<meta name="description" content="Default description" />
<link rel="canonical" href="https://site.test/" />
<meta property="og:title" content="Default title" />
<meta property="og:description" content="Default description" />
<meta property="og:url" content="https://site.test/" />
<meta name="twitter:title" content="Default title" />
<meta name="twitter:description" content="Default description" />
</head><body></body></html>`;

describe('escapeHtml', () => {
  it('neutralises every character that could break out of a tag or attribute', () => {
    expect(escapeHtml(`"><script>alert('x')</script> & more`)).toBe('&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; &amp; more');
  });
});

describe('injectPageMeta', () => {
  const meta = { title: 'Irish potato | AgriLink', description: '2,000 kg for sale', url: 'https://site.test/listings/1' };

  it('replaces the title, description, canonical address and share tags', () => {
    const html = injectPageMeta(template, meta);
    expect(html).toContain('<title>Irish potato | AgriLink</title>');
    expect(html).toContain('<meta name="description" content="2,000 kg for sale" />');
    expect(html).toContain('<link rel="canonical" href="https://site.test/listings/1" />');
    expect(html).toContain('<meta property="og:url" content="https://site.test/listings/1" />');
    expect(html).toContain('<meta name="twitter:title" content="Irish potato | AgriLink" />');
    expect(html).not.toContain('Default');
  });

  it('escapes what it inserts', () => {
    const html = injectPageMeta(template, { ...meta, title: 'A "quote" <b>', description: 'x" onload="evil()' });
    expect(html).toContain('A &quot;quote&quot; &lt;b&gt;');
    expect(html).not.toContain('onload="evil()');
  });

  it('keeps special replacement patterns such as $& and $1 literal', () => {
    const html = injectPageMeta(template, { ...meta, title: 'Price $& $1 $$', description: 'd' });
    expect(html).toContain('<title>Price $&amp; $1 $$</title>');
  });
});
