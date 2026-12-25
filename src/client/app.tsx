import { BookOpen, Settings2, Trophy, UserRound, Users } from 'lucide-react';
import { Component, lazy, type ReactNode, Suspense, useEffect } from 'react';
import { type BaseLocationHook, Link, Route, Router, Switch, useLocation, useRoute } from 'wouter';
import { create } from 'zustand';
import { describeOptions } from '../shared/options';
import { themeById } from './board/themes';
import { LobbyPage } from './pages/lobby';
import { dismissToast, useApp } from './state/app';
import { useSettings } from './state/settings';
import { ensureMe, IdentityDialog } from './ui/identity';
import { Avatar, Button, Dialog, IconButton, Wordmark } from './ui/kit';

const loadRoom = () => import('./pages/room');
const RoomPage = lazy(loadRoom);
const LeaderboardPage = lazy(() => import('./pages/leaderboard'));
const ProfilePage = lazy(() => import('./pages/profile'));
const ReplayPage = lazy(() => import('./pages/replay'));
const RulesPage = lazy(() => import('./pages/rules'));
const SettingsDialog = lazy(() => import('./ui/settings'));

export const useSettingsDialog = create<{ open: boolean }>(() => ({ open: false }));
export const openSettings = (): void => useSettingsDialog.setState({ open: true });

/** Adların yanındaki pul işareti, oyuncunun kendi tahtasındaki pulla aynı renkte olsun. */
function useCheckerColors(): void {
  const theme = useSettings((s) => s.theme);
  useEffect(() => {
    const { style } = document.documentElement;
    themeById(theme).checkers.forEach(({ color, ring }, side) => {
      style.setProperty(`--checker-${side}`, color);
      style.setProperty(`--checker-${side}-ring`, ring ?? '');
    });
  }, [theme]);
}

export function App({ hook }: { hook?: BaseLocationHook }) {
  useCheckerColors();
  // Lobideyken masanın kodunu arkadan indir: odaya girince beklenmesin.
  useEffect(() => {
    const timer = setTimeout(() => void loadRoom(), 2500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Router {...(hook && { hook })}>
      <Boundary>
        <Suspense fallback={<Loading />}>
          <Switch>
            <Route path="/oda/:code">
              {({ code }) => <RoomPage key={code.toUpperCase()} code={code.toUpperCase()} />}
            </Route>
            <Route path="/tekrar/:id">{({ id }) => <ReplayPage key={id} id={id} />}</Route>
            <Route>
              <Shell>
                <Suspense fallback={<Loading />}>
                  <Switch>
                    <Route path="/" component={LobbyPage} />
                    <Route path="/siralama" component={LeaderboardPage} />
                    <Route path="/oyuncu/:id">{({ id }) => <ProfilePage key={id} id={id} />}</Route>
                    <Route path="/kurallar" component={RulesPage} />
                    <Route component={NotFound} />
                  </Switch>
                </Suspense>
              </Shell>
            </Route>
          </Switch>
        </Suspense>
      </Boundary>
      <Overlays />
    </Router>
  );
}

const Loading = () => (
  <div className="loading" role="status">
    <span className="spinner" />
    <span className="visually-hidden">Yükleniyor</span>
  </div>
);

const NAV = [
  { href: '/', label: 'Lobi', icon: Users },
  { href: '/siralama', label: 'Sıralama', icon: Trophy },
  { href: '/kurallar', label: 'Kurallar', icon: BookOpen },
] as const;

function Shell({ children }: { children: ReactNode }) {
  const me = useApp((s) => s.me);
  const [location] = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: her sayfa değişiminde başa dön
  useEffect(() => {
    scrollTo(0, 0);
  }, [location]);
  return (
    <div className="shell">
      <header className="site-head">
        <Link href="/" className="brand" aria-label="Tavla ana sayfa">
          <Wordmark height={20} />
        </Link>
        <nav aria-label="Ana menü">
          {NAV.map(({ href, label, icon: Icon }) => (
            <NavLink key={href} href={href}>
              <Icon size={20} aria-hidden="true" />
              {label}
            </NavLink>
          ))}
          <span className="nav-me">
            {me ? (
              <NavLink href={`/oyuncu/${me.id}`}>
                <UserRound size={20} aria-hidden="true" />
                Profil
              </NavLink>
            ) : (
              <button type="button" className="nav-link" onClick={() => void ensureMe()}>
                <UserRound size={20} aria-hidden="true" />
                Giriş
              </button>
            )}
          </span>
        </nav>
        <div className="site-user">
          <Account />
          <IconButton label="Ayarlar" onClick={openSettings}>
            <Settings2 size={21} />
          </IconButton>
        </div>
      </header>
      {children}
    </div>
  );
}

function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const [active] = useRoute(href);
  return (
    <Link href={href} className="nav-link" aria-current={active ? 'page' : undefined}>
      {children}
    </Link>
  );
}

function Account() {
  const me = useApp((s) => s.me);
  const greeted = useApp((s) => s.greeted);
  if (me)
    return (
      <Link href={`/oyuncu/${me.id}`} className="account">
        <Avatar id={me.avatar} size={32} />
        <span className="person-name">{me.name}</span>
        <strong className="num">{me.rating}</strong>
      </Link>
    );
  if (!greeted) return null;
  return (
    <Button size="sm" onClick={() => void ensureMe()}>
      Takma ad seç
    </Button>
  );
}

function NotFound() {
  return (
    <main className="page">
      <h1>Sayfa bulunamadı</h1>
      <p className="muted">Link eksik kopyalanmış olabilir.</p>
      <Link href="/" className="btn" data-variant="primary">
        Lobiye git
      </Link>
    </main>
  );
}

/** Her sayfanın üstünde duran pencereler ve bildirimler. */
function Overlays() {
  const { status, outdated, solo, greeted, toasts } = useApp();
  const settings = useSettingsDialog((s) => s.open);
  return (
    <>
      {outdated ? (
        <div className="notice-bar" role="alert">
          Yeni sürüm hazır.
          <Button size="sm" onClick={() => location.reload()}>
            Yenile
          </Button>
        </div>
      ) : (
        status !== 'online' &&
        (greeted || status === 'offline') && (
          <div className="notice-bar" role="status">
            <span className="spinner" aria-hidden="true" />
            Bağlantı koptu, yeniden bağlanılıyor…
          </div>
        )
      )}
      {solo && (status === 'online' || !greeted) && (
        <div className="notice-bar" role="status">
          {greeted
            ? 'Arkadaşlarına şu an ulaşılamıyor. Bağlantı gelince kendiliğinden düzelir, o zamana kadar bota karşı oynayabilirsin.'
            : 'Arkadaşlarına şu an ulaşılamıyor, yeniden deneniyor…'}
        </div>
      )}
      <InvitePopup />
      <IdentityDialog />
      <Suspense>
        {settings && <SettingsDialog onClose={() => useSettingsDialog.setState({ open: false })} />}
      </Suspense>
      <div className="toasts" role="status">
        {toasts.map(({ id, level, text }) => (
          <button key={id} type="button" data-level={level} onClick={() => dismissToast(id)}>
            {text}
          </button>
        ))}
      </div>
    </>
  );
}

function InvitePopup() {
  const invite = useApp((s) => s.invite);
  const [, navigate] = useLocation();
  if (!invite) return null;
  const close = () => useApp.setState({ invite: null });
  return (
    <Dialog
      title={`${invite.from.name} seni tavlaya çağırıyor`}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Şimdi değil</Button>
          <Button
            variant="primary"
            onClick={() => {
              close();
              navigate(`/oda/${invite.code}`, { state: { sit: true } });
            }}
          >
            Masaya otur
          </Button>
        </>
      }
    >
      <div className="invite-card">
        <Avatar id={invite.from.avatar} size={64} />
        <p>{describeOptions(invite.options)}</p>
      </div>
    </Dialog>
  );
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="page">
        <h1>Beklenmeyen bir hata oldu</h1>
        <p className="muted">Maçın kaybolmadı; sayfayı yenileyince kaldığın yerden sürer.</p>
        <Button variant="primary" onClick={() => location.reload()}>
          Sayfayı yenile
        </Button>
      </main>
    );
  }
}
