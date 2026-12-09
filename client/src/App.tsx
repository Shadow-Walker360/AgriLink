import { lazy, ReactNode, Suspense } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import { useAuth } from './lib/auth';
import { usePageMeta } from './lib/seo';
import type { Role } from './lib/types';
import { AdminPage } from './pages/admin/AdminPage';
import { Join, SignIn } from './pages/Auth';
import { ListingDetail } from './pages/ListingDetail';
import { Market } from './pages/Market';
import { MyListings } from './pages/MyListings';
import { Offers } from './pages/Offers';
import { OrderDetailPage } from './pages/OrderDetail';
import { Orders } from './pages/Orders';
import { Sell } from './pages/Sell';

function Guard({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/signin" state={{ from: location.pathname + location.search }} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={user.role === 'ADMIN' ? '/admin' : '/market'} replace />;
  return <>{children}</>;
}

function NotFound() {
  usePageMeta({ title: 'Page not found | AgriLink', noindex: true });
  return (
    <div className="empty">
      <h2>We could not find that page</h2>
      <p className="muted">The link may be old, or the page may have moved.</p>
      <Link className="btn" to="/market">
        Back to the market
      </Link>
    </div>
  );
}

// The company landing page has its own fonts and styles, so it is loaded only when someone opens it.
const Landing = lazy(() => import('./pages/Landing'));

export function App() {
  return (
    <Routes>
      <Route
        index
        element={
          <Suspense fallback={<div style={{ minHeight: '100vh', background: '#fbfbf8' }} aria-busy="true" />}>
            <Landing />
          </Suspense>
        }
      />
      <Route element={<Layout />}>
        <Route path="market" element={<Market />} />
        <Route path="listings/:id" element={<ListingDetail />} />
        <Route path="signin" element={<SignIn />} />
        <Route path="join" element={<Join />} />
        <Route
          path="sell"
          element={
            <Guard roles={['FARMER']}>
              <Sell />
            </Guard>
          }
        />
        <Route
          path="my/listings"
          element={
            <Guard roles={['FARMER']}>
              <MyListings />
            </Guard>
          }
        />
        <Route
          path="my/offers"
          element={
            <Guard roles={['FARMER', 'BUYER']}>
              <Offers />
            </Guard>
          }
        />
        <Route
          path="my/orders"
          element={
            <Guard roles={['FARMER', 'BUYER']}>
              <Orders />
            </Guard>
          }
        />
        <Route
          path="orders/:id"
          element={
            <Guard roles={['FARMER', 'BUYER']}>
              <OrderDetailPage />
            </Guard>
          }
        />
        <Route
          path="admin/*"
          element={
            <Guard roles={['ADMIN']}>
              <AdminPage />
            </Guard>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
