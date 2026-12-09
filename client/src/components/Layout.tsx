import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { useAuth } from '../lib/auth';
import { BrandMark } from './BrandMark';
import { useT } from '../lib/i18n';

export function Layout() {
  const { user, signOut } = useAuth();
  const { t, lang, setLang } = useT();
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const links = [{ to: '/market', label: t('nav.market'), end: true }];
  if (user?.role === 'FARMER') {
    links.push({ to: '/sell', label: t('nav.sell'), end: false }, { to: '/my/listings', label: t('nav.listings'), end: false });
  }
  if (user && user.role !== 'ADMIN') {
    links.push({ to: '/my/offers', label: t('nav.offers'), end: false }, { to: '/my/orders', label: t('nav.orders'), end: false });
  }
  if (user?.role === 'ADMIN') links.push({ to: '/admin', label: t('nav.admin'), end: false });

  return (
    <div className={`shell ${user ? 'has-tabbar' : ''}`}>
      <a className="sr-only" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="wrap">
          <NavLink to="/" className="brand" aria-label="AgriLink home">
            <BrandMark />
            AgriLink
          </NavLink>
          <nav className="nav" aria-label="Main">
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} end={l.end}>
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="topbar-end">
            <div className="lang" role="group" aria-label="Language">
              <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>
                EN
              </button>
              <button type="button" aria-pressed={lang === 'sw'} onClick={() => setLang('sw')}>
                SW
              </button>
            </div>
            {user ? (
              <>
                <span className="who">{user.fullName.split(' ')[0]}</span>
                <nav className="nav" style={{ display: 'flex', marginLeft: 0 }} aria-label="Account">
                  <button type="button" onClick={() => void signOut()}>
                    {t('nav.signOut')}
                  </button>
                </nav>
              </>
            ) : (
              <nav className="nav" style={{ display: 'flex', marginLeft: 0 }} aria-label="Account">
                <NavLink to="/signin">{t('nav.signIn')}</NavLink>
                <NavLink to="/join" className="hide-sm">
                  {t('nav.join')}
                </NavLink>
              </nav>
            )}
          </div>
        </div>
      </header>

      <main id="main">
        <div className="wrap">
          <Outlet />
        </div>
      </main>

      {user && (
        <nav className="tabbar" aria-label="Main">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end}>
              {l.label}
            </NavLink>
          ))}
        </nav>
      )}

      <footer className="footer">
        <div className="wrap stack-sm">
          <p>AgriLink connects farmers in Uasin Gishu and Nandi with buyers. Payments are made through M-Pesa Buy Goods.</p>
          <p>Prices shown are real completed sales. Asking prices are what sellers want today and can change.</p>
        </div>
      </footer>
    </div>
  );
}
