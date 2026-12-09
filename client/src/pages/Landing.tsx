import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource/public-sans/latin-400.css';
import '@fontsource/public-sans/latin-600.css';
import './landing.css';

import { FormEvent, SyntheticEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../lib/auth';
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE, usePageMeta } from '../lib/seo';
import { CONTACT_EMAIL } from '../lib/site';

const IMG = (id: string, width: number) => `https://images.unsplash.com/${id}?w=${width}&q=75&auto=format&fit=crop&ixlib=rb-4.1.0`;
const hideBroken = (e: SyntheticEvent<HTMLImageElement>) => {
  e.currentTarget.style.visibility = 'hidden';
};

function appHome(role: 'FARMER' | 'BUYER' | 'ADMIN'): string {
  return role === 'ADMIN' ? '/admin' : role === 'FARMER' ? '/my/listings' : '/market';
}

function Header() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const sync = () => setScrolled(window.scrollY > 40);
    sync();
    window.addEventListener('scroll', sync, { passive: true });
    return () => window.removeEventListener('scroll', sync);
  }, []);

  const close = () => setOpen(false);

  return (
    <header className={`lp-site-header ${scrolled ? 'lp-scrolled' : ''} ${open ? 'lp-menu-open' : ''}`} id="top">
      <a className="lp-brand" href="#top" aria-label="AgriLink home">
        <span className="lp-brand-mark">
          <BrandMark />
        </span>
        <span className="lp-brand-name">agrilink</span>
      </a>
      <button
        type="button"
        className="lp-menu-toggle"
        aria-label={open ? 'Close navigation' : 'Open navigation'}
        aria-expanded={open}
        aria-controls="lp-nav"
        onClick={() => setOpen((v) => !v)}
      >
        <span />
        <span />
      </button>
      <nav className={`lp-main-nav ${open ? 'lp-open' : ''}`} id="lp-nav" aria-label="Main">
        <a href="#about" onClick={close}>
          Who we are
        </a>
        <a href="#what-we-do" onClick={close}>
          What we do
        </a>
        <a href="#why" onClick={close}>
          Why AgriLink
        </a>
        <a href="#contact" onClick={close}>
          Contact
        </a>
        <Link to="/market" onClick={close}>
          Marketplace
        </Link>
        {user ? (
          <Link className="lp-nav-cta" to={appHome(user.role)} onClick={close}>
            Open my account
          </Link>
        ) : (
          <>
            <Link to="/signin" onClick={close}>
              Sign in
            </Link>
            <Link className="lp-nav-cta" to="/join" onClick={close}>
              Create account
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}

function ContactForm() {
  const [feedback, setFeedback] = useState<{ text: string; warning: boolean }>({
    text: 'The form will prepare an email using the official contact address configured by AgriLink.',
    warning: false,
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.reportValidity()) return;
    if (!CONTACT_EMAIL.trim()) {
      setFeedback({
        text: "The enquiry form is ready, but AgriLink's verified business email has not been set up yet. Please check back soon.",
        warning: true,
      });
      return;
    }
    const data = new FormData(form);
    const field = (name: string) => String(data.get(name) ?? '').trim();
    const name = field('name');
    const interest = field('interest');
    const subject = encodeURIComponent(`AgriLink enquiry: ${interest}`);
    const body = encodeURIComponent(
      `Hello AgriLink,\n\nMy name is ${name}.\nMy email address is ${field('email')}.\nI'm interested in: ${interest}.\n\n${field('message')}\n\nRegards,\n${name}`,
    );
    setFeedback({
      text: 'Your email application should open with the enquiry prepared. Review it and send it to contact AgriLink.',
      warning: false,
    });
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
  };

  return (
    <form onSubmit={submit}>
      <div className="lp-form-row">
        <label>
          Your name
          <input type="text" name="name" placeholder="How should we address you?" autoComplete="name" required />
        </label>
        <label>
          Email address
          <input type="email" name="email" placeholder="you@example.com" autoComplete="email" required />
        </label>
      </div>
      <label>
        I'm interested in
        <select name="interest" required defaultValue="">
          <option value="" disabled>
            Select an area
          </option>
          <option>Partnership opportunities</option>
          <option>Joining as a farmer or producer</option>
          <option>Buying or sourcing agricultural produce</option>
          <option>Business or service provider collaboration</option>
          <option>Investment or strategic discussion</option>
          <option>Media or general enquiry</option>
          <option>Other</option>
        </select>
      </label>
      <label>
        Your message
        <textarea name="message" rows={4} placeholder="Tell us a little about your interest..." required />
      </label>
      <button className="lp-button lp-button-primary" type="submit">
        Prepare enquiry
      </button>
      <p className={`lp-form-feedback ${feedback.warning ? 'lp-feedback-warning' : ''}`} role="status">
        {feedback.text}
      </p>
    </form>
  );
}

export default function Landing() {
  const { user } = useAuth();
  usePageMeta({ title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION, path: '/' });

  return (
    <div className="lp">
      <Header />

      <main>
        <section className="lp-hero">
          <img
            className="lp-hero-img"
            src={IMG('photo-1742106856764-148b748b4d3c', 1800)}
            alt="Rows of tea bushes on a rolling green hillside in morning mist"
            fetchPriority="high"
            onError={hideBroken}
          />
          <div className="lp-hero-content">
            <h1>Connecting the people who feed the future.</h1>
            <p className="lp-hero-copy">
              AgriLink is being built to help farmers, buyers and transporters find each other, agree terms and move produce to market. We
              are starting in Kenya.
            </p>
            <div className="lp-hero-actions">
              <Link className="lp-button lp-button-primary" to="/market">
                Browse produce
              </Link>
              {user ? (
                <Link className="lp-button lp-button-ghost" to={appHome(user.role)}>
                  Open my account
                </Link>
              ) : (
                <Link className="lp-button lp-button-ghost" to="/signin">
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </section>

        <section className="lp-today" aria-labelledby="lp-today-title">
          <h2 id="lp-today-title">The marketplace is open in Uasin Gishu and Nandi.</h2>
          <div className="lp-today-grid">
            <article>
              <h3>For farmers</h3>
              <p>
                List your produce at a price you choose, see what buyers have really paid this month, and reply to offers. You are paid once
                the buyer confirms the goods arrived.
              </p>
              <Link className="lp-text-link" to={user ? '/sell' : '/join'}>
                {user ? 'List your produce' : 'Create a farmer account'}
              </Link>
            </article>
            <article>
              <h3>For buyers</h3>
              <p>
                Compare sold prices with asking prices, make an offer, and pay by M-Pesa Buy Goods. The farmer is paid after you confirm
                what you received.
              </p>
              <Link className="lp-text-link" to="/market">
                Browse the marketplace
              </Link>
            </article>
          </div>
        </section>

        <section className="lp-about lp-section-pad" id="about">
          <figure className="lp-photo lp-about-photo">
            <img
              src={IMG('photo-1741874299706-2b8e16839aaa', 1100)}
              alt="A farmer tending his crops in a green field"
              loading="lazy"
              width={880}
              height={1100}
              onError={hideBroken}
            />
          </figure>
          <div className="lp-about-text">
            <h2>More than a marketplace.</h2>
            <p className="lp-lead">
              AgriLink is an agricultural marketplace and fintech-oriented company being built to connect the people, products and services
              that make agriculture work.
            </p>
            <p>
              Agriculture is a network. A farmer prepares the land, a buyer sources produce, a transporter moves it, a processor adds value.
              We want those connections to be more direct, visible and dependable.
            </p>
            <p>
              We are starting with a Kenya-focused foundation and designing for the possibility of serving agricultural markets across
              Africa over time.
            </p>
          </div>
          <div className="lp-principles">
            <div>
              <strong>People first</strong>
              <p>Built around the realities of agricultural communities.</p>
            </div>
            <div>
              <strong>Trade with trust</strong>
              <p>Clearer transactions, accountability and traceability.</p>
            </div>
            <div>
              <strong>Growth together</strong>
              <p>Connecting the wider agricultural value chain.</p>
            </div>
          </div>
        </section>

        <section className="lp-what lp-section-pad" id="what-we-do">
          <div className="lp-section-head">
            <h2>Bringing the agricultural value chain together</h2>
            <p>
              Our platform vision connects everyday agricultural needs with the tools, services and relationships that help producers and
              businesses move forward.
            </p>
          </div>

          <div className="lp-feature-grid">
            <article className="lp-feature lp-feature-wide">
              <figure className="lp-photo">
                <img
                  src={IMG('photo-1734255026082-82fdc81991f0', 1400)}
                  alt="A tomato and pepper seller arranging her stall at a market"
                  loading="lazy"
                  onError={hideBroken}
                />
              </figure>
              <div className="lp-feature-text">
                <h3>Agricultural marketplace</h3>
                <p>
                  Connect producers, buyers, cooperatives and businesses through produce listings, procurement, offers and negotiated trade.
                </p>
              </div>
            </article>
            <article className="lp-feature lp-feature-tall">
              <figure className="lp-photo">
                <img
                  src={IMG('photo-1761839257144-297ce252742e', 1000)}
                  alt="A woman using a laptop in a field"
                  loading="lazy"
                  onError={hideBroken}
                />
              </figure>
              <div className="lp-feature-text">
                <h3>Agricultural intelligence</h3>
                <p>Make useful farm information easier to reach through weather insights, crop guidance and practical learning.</p>
              </div>
            </article>
          </div>

          <div className="lp-service-row">
            <article>
              <h3>Financial technology</h3>
              <p>Build clearer transaction records, payment workflows and pathways to appropriate financial partners.</p>
            </article>
            <article>
              <h3>Supply chain and logistics</h3>
              <p>Connect transport, storage, handling and delivery services so goods move efficiently.</p>
            </article>
            <article>
              <h3>Farm operations and services</h3>
              <p>Develop access to farm services, machinery, labour and managed agricultural operations.</p>
            </article>
            <article>
              <h3>Quality and traceability</h3>
              <p>Support product quality records, batch histories and visibility from production to destination.</p>
            </article>
          </div>
          <p className="lp-scope-note">
            <strong>Our direction:</strong> these are capabilities within AgriLink's planned ecosystem. They represent the company's
            development vision, not a claim that every service is currently live or licensed.
          </p>
        </section>

        <section className="lp-why lp-section-pad" id="why">
          <div className="lp-why-text">
            <h2>Agriculture creates value. Connection unlocks it.</h2>
            <p className="lp-why-lead">
              Across the agricultural value chain, opportunity is lost when the people, information and services needed to complete a
              transaction cannot find one another.
            </p>
            <dl className="lp-challenges">
              <div>
                <dt>Fragmented markets</dt>
                <dd>Producers and buyers can struggle to discover one another and coordinate demand.</dd>
              </div>
              <div>
                <dt>Limited visibility</dt>
                <dd>Price, quality, origin and availability can be hard to verify.</dd>
              </div>
              <div>
                <dt>Disconnected services</dt>
                <dd>Finance, transport, storage, equipment and expertise are often accessed separately.</dd>
              </div>
              <div>
                <dt>Uncertain transactions</dt>
                <dd>Unclear terms, weak records and limited accountability undermine trust.</dd>
              </div>
            </dl>
            <p className="lp-why-close">
              AgriLink exists to help close those gaps with a more coordinated, transparent and accessible system.
            </p>
          </div>
          <figure className="lp-photo lp-why-photo">
            <img
              src={IMG('photo-1710149484964-d966b771c204', 1100)}
              alt="Hands holding a handful of grain"
              loading="lazy"
              onError={hideBroken}
            />
          </figure>
        </section>

        <section className="lp-how lp-section-pad">
          <div className="lp-section-head">
            <h2>Designed around the whole journey</h2>
            <p>
              We think beyond the moment a product is listed. The goal is to connect the steps that turn production into reliable trade.
            </p>
          </div>
          <ol className="lp-journey">
            <li>
              <span className="lp-step-no">1</span>
              <h3>Grow</h3>
              <p>Farmers and producer groups plan, cultivate and prepare produce.</p>
            </li>
            <li>
              <span className="lp-step-no">2</span>
              <h3>Connect</h3>
              <p>Buyers and producers discover opportunities and agree on terms.</p>
            </li>
            <li>
              <span className="lp-step-no">3</span>
              <h3>Coordinate</h3>
              <p>Quality, payments, logistics and delivery are organised.</p>
            </li>
            <li>
              <span className="lp-step-no">4</span>
              <h3>Move value</h3>
              <p>Produce reaches markets, businesses and consumers.</p>
            </li>
          </ol>
        </section>

        <section className="lp-future" id="future">
          <img
            className="lp-future-img"
            src={IMG('photo-1761634373241-5abcfcaa0c39', 1800)}
            alt="Farm workers planting crops in a field"
            loading="lazy"
            onError={hideBroken}
          />
          <div className="lp-future-panel">
            <h2>From agricultural marketplace to connected infrastructure</h2>
            <p>
              Our long-term ambition is to help build the infrastructure that supports agricultural commerce across Africa, from farm-level
              activity to regional supply chains.
            </p>
            <a href="#contact" className="lp-button lp-button-primary">
              Explore a partnership
            </a>
          </div>
        </section>

        <section className="lp-contact lp-section-pad" id="contact">
          <div className="lp-contact-intro">
            <h2>Have an idea? Let's grow something.</h2>
            <p>
              Whether you are a farmer, buyer, cooperative, agricultural business, service provider, investor or potential partner, we would
              be glad to hear from you. Tell us what you are working on and how we could work together.
            </p>
          </div>
          <div className="lp-contact-panel">
            <ContactForm />
            <div className="lp-direct-contact">
              <span>Direct contact</span>
              <div>
                <strong>{CONTACT_EMAIL.trim() || 'Official email to be announced'}</strong>
                {!CONTACT_EMAIL.trim() && <small>The business email will appear here once it is set up.</small>}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-site-footer">
        <div className="lp-footer-main">
          <a className="lp-brand lp-footer-brand" href="#top">
            <span className="lp-brand-mark">
              <BrandMark />
            </span>
            <span className="lp-brand-name">agrilink</span>
          </a>
          <p>Connecting Agriculture. Empowering Trade.</p>
          <nav className="lp-footer-links" aria-label="Footer">
            <Link to="/market">Marketplace</Link>
            <Link to="/signin">Sign in</Link>
            <Link to="/join">Create account</Link>
            <a href="#top">Back to top</a>
          </nav>
        </div>
        <div className="lp-footer-bottom">
          <span>© {new Date().getFullYear()} AgriLink. All rights reserved.</span>
          <span>Building from Kenya, with an African outlook.</span>
        </div>
        <p className="lp-footer-credits">
          Photos from Unsplash: Rohit Dey, Richard Nyoni, Tunde Buremo, Ali Mkumbwa, Land O'Lakes, Inc. and alexandr Kornienko. Replace with
          AgriLink's own photography when available.
        </p>
        <p className="lp-footer-disclaimer">
          AgriLink's services and capabilities are under development. Availability, licensing and operating scope may vary. This website
          does not constitute an offer of regulated financial, insurance or other licensed services.
        </p>
      </footer>
    </div>
  );
}
