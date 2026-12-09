# Search visibility and launch checklist

## What is in place

| Area | What was done | Where |
|---|---|---|
| Page title and description | Optimised for the home page. Each public page then sets its own as the visitor browses | `client/index.html`, `client/src/lib/seo.ts` |
| Crawl rules | `index, follow` on public pages. `noindex` on sign-in, selling, offers, orders and admin, both in the page and as a server header | `seo.ts`, `api/src/web/serve-web.ts` |
| Canonical address | One per page. Filters on the marketplace all point to `/market`, so they do not compete with each other | `seo.ts` |
| Share previews | Open Graph and Twitter tags with a 1200 by 630 image, so links look right on WhatsApp, Facebook and X | `client/index.html`, `client/public/og-image.png` |
| Structured data | `Organization`, `WebSite` and `WebApplication` as JSON-LD | `client/index.html` |
| `robots.txt` | Allows public pages, blocks private ones, lists both sitemaps | `client/public/robots.txt` |
| `sitemap.xml` | The fixed public pages | `client/public/sitemap.xml` |
| `sitemap-listings.xml` | Built from the database: only produce that is for sale | `api/src/web/serve-web.ts` |
| Real 404s | An address the app does not have returns status 404, not a blank page with status 200 | `serve-web.ts` |
| Listing share previews | Each listing page is served with its own title, description and canonical address, so a listing shared on WhatsApp shows that listing | `serve-web.ts` |
| Browser titles | The tab title follows the marketplace filters and the listing being viewed | `Market.tsx`, `ListingDetail.tsx` |

### The routes

| Address | Indexed | Notes |
|---|---|---|
| `/` | yes | Company landing page |
| `/market` | yes | The marketplace |
| `/join` | yes | Create an account |
| `/listings/<id>` | yes, while for sale | Its own title and description |
| `/signin`, `/sell`, `/my/...`, `/orders/...`, `/admin...` | no | Private or thin |

### One setting for the domain

The files in the repository contain the placeholder `https://agrilink.co.ke`. The server replaces it with the `SITE_URL` setting every time it serves `index.html`, `robots.txt` and `sitemap.xml`, and uses it for the listings sitemap and listing previews. In production the server refuses to start without `SITE_URL`, and it must start with `https://`. You never need to search and replace the domain in the code.

## Limits to know about

- **The pages are drawn in the browser.** Google runs JavaScript and will read them, but it can take longer than for plain HTML. The home page tags and structured data are in the HTML itself, and listing pages get their tags from the server, so sharing and the first crawl do not depend on it.
- **No structured data for individual listings.** Google's product results need photos of the product, which listings do not have yet.
- **The landing page photographs load from Unsplash.** They need the visitor's browser to reach Unsplash. Replace them with your own photos, served from this site, for speed and reliability. If you do, you can remove `https://images.unsplash.com` from the content security policy in `api/src/app.setup.ts`.
- **A new site with no links to it is indexed slowly.** Expect days to weeks, not hours.
- **Wording.** The page descriptions say payments are by M-Pesa Buy Goods and that the farmer is paid after delivery is confirmed. They deliberately do not say "escrow", which implies a licensed service. Keep the USSD mention only once your USSD code is live.

## Before you buy the domain

Nothing needs changing in code. Choose one name, for example `agrilink.co.ke`, and decide whether the address uses `www`. Pick one form and redirect the other to it at your host.

## Checklist after you have a domain

### 1. Replace these

| What | Where | Why |
|---|---|---|
| `SITE_URL=https://yourdomain.co.ke` | `api/.env`, or your host's settings | Canonical addresses, share tags, structured data, `robots.txt`, both sitemaps |
| `MPESA_CALLBACK_BASE_URL=https://yourdomain.co.ke` | the same place | Daraja must reach your callback. Update it in the Daraja portal too |
| `CONTACT_EMAIL` | `client/src/lib/site.ts`, then rebuild | The landing page enquiry form and the contact line |
| Landing photographs | `client/src/pages/Landing.tsx` | Optional but recommended: your own photos |
| `lastmod` dates | `client/public/sitemap.xml` | Update when the landing page content changes |

Restart the server after changing settings, and rebuild (`npm run build`) after changing `site.ts`.

### 2. Check it works

Open these in a browser and confirm the new domain appears, not `agrilink.co.ke`:

- `https://yourdomain.co.ke/robots.txt`
- `https://yourdomain.co.ke/sitemap.xml`
- `https://yourdomain.co.ke/sitemap-listings.xml`
- View the source of `https://yourdomain.co.ke/` and check the canonical link and `og:url`.

### 3. Google Search Console

1. Go to search.google.com/search-console and sign in with the Google account that will own the site.
2. Choose **Add property**, then **Domain** and enter `yourdomain.co.ke`. This covers `http`, `https` and `www` together.
3. Google shows a TXT record. Add it at your domain registrar's DNS settings, wait a few minutes, then press **Verify**. (If you prefer **URL prefix** instead, enter the full address and use the HTML file method: put the file Google gives you in `client/public/`, rebuild and redeploy, then verify.)
4. Open **Sitemaps** in the left menu. In "Add a new sitemap" enter `sitemap.xml` and press **Submit**. Do the same for `sitemap-listings.xml`. Both should show the status **Success** and a count of discovered pages. If one shows an error, open it and read the reason.
5. Open **URL inspection**, paste `https://yourdomain.co.ke/`, wait for the result, press **Test live URL**, then **Request indexing**. Repeat for `https://yourdomain.co.ke/market`.
6. In the same inspection, press **View tested page** and check the screenshot shows the page properly drawn.
7. Check structured data at search.google.com/test/rich-results with your address. `Organization` and `WebSite` should read as valid.
8. Over the next weeks, watch **Pages** (what is indexed and why anything is not) and **Performance** (searches that showed you).

### 4. Check the share preview

Send `https://yourdomain.co.ke/` to yourself on WhatsApp and confirm the image, title and description. If you change the tags later, the Facebook Sharing Debugger (developers.facebook.com/tools/debug) can refresh Facebook and WhatsApp's remembered copy.

## When you add a page

1. Add the route in `client/src/App.tsx` and call `usePageMeta` in the page.
2. Add the pattern to `KNOWN_PAGES` in `api/src/web/serve-web.ts` (and to `PRIVATE_PAGES` if it is private), or the server will answer 404.
3. If it is public, add it to `client/public/sitemap.xml`. If it is private, add it to `robots.txt`.
