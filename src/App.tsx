import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from './api';
import { LandingView } from './views/LandingView';
import { PortalLoginView } from './views/PortalLoginView';
import { PublicMenuView } from './views/PublicMenuView';
import { PublicBillView } from './views/PublicBillView';
import { WaiterDashboard } from './views/WaiterDashboard';
import { CashierDashboard } from './views/CashierDashboard';
import { OwnerDashboard } from './views/OwnerDashboard';
import { PlatformAdminDashboard } from './views/PlatformAdminDashboard';
import type { AuthUser, TenantSubscription, UserRole } from './types';

function defaultRouteForRole(role: UserRole): string {
  switch (role) {
    case 'super_admin':
      return '/admin/platform';
    case 'bar_owner':
      return '/owner/dashboard';
    case 'cashier':
      return '/staff/cashier';
    case 'waiter':
    default:
      return '/staff/waiter';
  }
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  // Session token held strictly in React memory (never written to localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [subscription, setSubscription] = useState<TenantSubscription | null>(null);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname || '/');
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleLoginSuccess = (
    accessToken: string,
    authUser: AuthUser,
    authSub: TenantSubscription | null
  ) => {
    setToken(accessToken);
    setUser(authUser);
    setSubscription(authSub);
    navigate(defaultRouteForRole(authUser.role));
  };

  const handleLogout = async () => {
    const activeToken = token;
    const prevPortal = user?.portal;
    setToken(null);
    setUser(null);
    setSubscription(null);
    if (activeToken) {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST', token: activeToken });
      } catch {
        // Token already cleared from memory
      }
    }
    navigate(prevPortal ? `/login/${prevPortal}` : '/');
  };

  // 1. Pure Guest QR Ordering & Running Bill Routes (100% segregated from Staff/Admin portals)
  const menuMatch = pathname.match(/^\/menu\/([^/]+)\/([^/]+)\/?$/);
  if (menuMatch) {
    const tenantSlug = decodeURIComponent(menuMatch[1]);
    const qrToken = decodeURIComponent(menuMatch[2]);
    return (
      <PublicMenuView
        tenantSlug={tenantSlug}
        qrToken={qrToken}
        onViewBill={() =>
          navigate(`/bill/${encodeURIComponent(tenantSlug)}/${encodeURIComponent(qrToken)}`)
        }
      />
    );
  }

  const billMatch = pathname.match(/^\/bill\/([^/]+)\/([^/]+)\/?$/);
  if (billMatch) {
    const tenantSlug = decodeURIComponent(billMatch[1]);
    const qrToken = decodeURIComponent(billMatch[2]);
    return (
      <PublicBillView
        tenantSlug={tenantSlug}
        qrToken={qrToken}
        onBackToMenu={() =>
          navigate(`/menu/${encodeURIComponent(tenantSlug)}/${encodeURIComponent(qrToken)}`)
        }
      />
    );
  }

  // 2. Segregated Login Gateways (/login/owner, /login/staff, /login/admin)
  if (pathname === '/login/owner') {
    return (
      <PortalLoginView
        portal="owner"
        onBackHome={() => navigate('/')}
        onSwitchPortal={navigate}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  if (pathname === '/login/staff') {
    return (
      <PortalLoginView
        portal="staff"
        onBackHome={() => navigate('/')}
        onSwitchPortal={navigate}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  if (pathname === '/login/admin') {
    return (
      <PortalLoginView
        portal="admin"
        onBackHome={() => navigate('/')}
        onSwitchPortal={navigate}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  // 3. Strictly Segregated Authenticated Role Consoles
  if (token && user) {
    if (pathname.startsWith('/admin/platform') && user.role === 'super_admin') {
      return (
        <PlatformAdminDashboard
          token={token}
          user={user}
          onOpenCustomerMenu={(slug, qr) =>
            navigate(`/menu/${encodeURIComponent(slug)}/${encodeURIComponent(qr)}`)
          }
          onTokenRotated={setToken}
          onLogout={handleLogout}
        />
      );
    }

    if (pathname.startsWith('/owner/dashboard') && user.role === 'bar_owner') {
      return (
        <OwnerDashboard
          token={token}
          user={user}
          initialSubscription={subscription}
          onNavigate={navigate}
          onOpenCustomerMenu={(slug, qr) =>
            navigate(`/menu/${encodeURIComponent(slug)}/${encodeURIComponent(qr)}`)
          }
          onTokenRotated={setToken}
          onLogout={handleLogout}
        />
      );
    }

    // Cashier terminal: strictly Cashier and Venue Owner ONLY (Waiters cannot enter)
    if (
      pathname.startsWith('/staff/cashier') &&
      (user.role === 'cashier' || user.role === 'bar_owner')
    ) {
      return (
        <CashierDashboard
          token={token}
          user={user}
          onNavigate={navigate}
          onTokenRotated={setToken}
          onLogout={handleLogout}
        />
      );
    }

    // Waiter board: strictly Waiter and Venue Owner ONLY (Cashiers cannot enter)
    if (
      pathname.startsWith('/staff/waiter') &&
      (user.role === 'waiter' || user.role === 'bar_owner')
    ) {
      return (
        <WaiterDashboard
          token={token}
          user={user}
          onNavigate={navigate}
          onTokenRotated={setToken}
          onLogout={handleLogout}
        />
      );
    }

    // Authenticated user on / or an unauthorized path: render landing if explicitly at / else default console
    if (pathname === '/') {
      return <LandingView onNavigate={navigate} />;
    }

    const fallback = defaultRouteForRole(user.role);
    if (fallback === '/admin/platform') {
      return (
        <PlatformAdminDashboard
          token={token}
          user={user}
          onOpenCustomerMenu={(slug, qr) =>
            navigate(`/menu/${encodeURIComponent(slug)}/${encodeURIComponent(qr)}`)
          }
          onTokenRotated={setToken}
          onLogout={handleLogout}
        />
      );
    }
    if (fallback === '/owner/dashboard') {
      return (
        <OwnerDashboard
          token={token}
          user={user}
          initialSubscription={subscription}
          onNavigate={navigate}
          onOpenCustomerMenu={(slug, qr) =>
            navigate(`/menu/${encodeURIComponent(slug)}/${encodeURIComponent(qr)}`)
          }
          onTokenRotated={setToken}
          onLogout={handleLogout}
        />
      );
    }
    if (fallback === '/staff/cashier') {
      return (
        <CashierDashboard
          token={token}
          user={user}
          onNavigate={navigate}
          onTokenRotated={setToken}
          onLogout={handleLogout}
        />
      );
    }
    return (
      <WaiterDashboard
        token={token}
        user={user}
        onNavigate={navigate}
        onTokenRotated={setToken}
        onLogout={handleLogout}
      />
    );
  }

  // Unauthenticated access to protected routes redirects to the matching segregated login portal
  if (pathname.startsWith('/admin')) {
    return (
      <PortalLoginView
        portal="admin"
        onBackHome={() => navigate('/')}
        onSwitchPortal={navigate}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }
  if (pathname.startsWith('/owner')) {
    return (
      <PortalLoginView
        portal="owner"
        onBackHome={() => navigate('/')}
        onSwitchPortal={navigate}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }
  if (pathname.startsWith('/staff')) {
    return (
      <PortalLoginView
        portal="staff"
        onBackHome={() => navigate('/')}
        onSwitchPortal={navigate}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  return <LandingView onNavigate={navigate} />;
}
