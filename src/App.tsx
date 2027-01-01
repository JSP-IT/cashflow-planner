import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ChartLine,
  CircleAlert,
  Cloud,
  CloudOff,
  Eye,
  FileText,
  GitBranch,
  LayoutDashboard,
  ListChecks,
  LoaderCircle,
  LogOut,
  Menu,
  ReceiptText,
  Settings as SettingsIcon,
} from 'lucide-react';
import { SuiteBanners, SuiteBarAnnouncer, SuiteBell, useSuiteBar, type SuiteBarState } from './components/SuiteBar';
import { ToastProvider, useToast } from './components/Toasts';
import { localIsoDate } from './domain/dates';
import { LANGUAGES, type Language } from './domain/types';
import { TodayContext } from './hooks';
import { I18nProvider, browserLanguage, translator, useI18n } from './i18n';
import { LinkedProvider } from './linked';
import { ActualsPage } from './pages/ActualsPage';
import { ForecastPage } from './pages/ForecastPage';
import { OverviewPage } from './pages/OverviewPage';
import { PlanPage } from './pages/PlanPage';
import { ReportPage } from './pages/ReportPage';
import { ScenariosPage } from './pages/ScenariosPage';
import { SettingsPage } from './pages/SettingsPage';
import { SignInPage } from './pages/SignInPage';
import { ReceivedProvider } from './received';
import { href, useRoute, type Page } from './router';
import {
  AccessProvider,
  LOCAL_ACCESS,
  authStatus,
  browser,
  detectServerMode,
  serverAccess,
  signInUrl,
  signOut,
  useAccess,
  type Access,
  type AuthStatus,
  type ServerConfig,
} from './session';
import { StoreProvider, useStore, useStoreState } from './storage/context';
import { RemoteDatabase, RemoteError, saveLanguage, savedLanguage } from './storage/remote';
import { AppStore } from './storage/store';

function SaveStatus() {
  const { t } = useI18n();
  const { mode } = useAccess();
  const { status } = useStoreState();
  if (status === 'error')
    return (
      <span className="save-status error" role={mode === 'local' ? 'alert' : undefined}>
        {/* In server mode the problem is explained below the header. */}
        <CloudOff size={16} aria-hidden /> {mode === 'local' ? t('status.error') : <span className="label">{t('status.notSaved')}</span>}
      </span>
    );
  const label = status === 'saving' ? t('status.saving') : mode === 'server' ? t('status.savedShared') : t('status.saved');
  return (
    // The label is hidden visually where the header is crowded; the title then shows it on hover.
    <span className="save-status" aria-live="polite" title={label}>
      {status === 'saving' ? <LoaderCircle size={16} className="spin" aria-hidden /> : <Cloud size={16} aria-hidden />}
      <span className="label">{label}</span>
    </span>
  );
}

/** The way back to the suite: first in the header at every width, always with the same text; on a row of its own where there is little room. */
function SuiteLink() {
  const { t } = useI18n();
  const { suiteUrl } = useAccess();
  if (!suiteUrl) return null;
  return (
    <a className="suite-link" href={suiteUrl.endsWith('/') ? suiteUrl : `${suiteUrl}/`}>
      <ArrowLeft size={16} aria-hidden />
      <span>{t('nav.suite')}</span>
    </a>
  );
}

/** Server mode: the suite's bell, the signed-in person and signing out. */
function UserTools({ bar }: { bar: SuiteBarState | null }) {
  const { t } = useI18n();
  const { user, suiteUrl } = useAccess();
  const store = useStore();
  if (!user) return null;
  const out = async () => {
    await store.flush();
    const logoutUrl = await signOut();
    // A single sign-on session also ends at the provider, which then returns to the app's start page.
    browser.assign(logoutUrl ?? '/');
  };
  return (
    <div className="user-tools">
      {suiteUrl && bar && <SuiteBell bar={bar} />}
      <span className="user-name" title={user.email}>
        {t('auth.user', { name: user.name, role: t(`auth.role.${user.role}`) })}
      </span>
      <button type="button" className="icon-button" onClick={() => void out()} aria-label={t('auth.signOut')} title={t('auth.signOut')}>
        <LogOut size={18} aria-hidden />
      </button>
    </div>
  );
}

/** Server mode: why the last change was not saved, with what the person can do about it. */
function SyncProblem() {
  const { t } = useI18n();
  const store = useStore();
  const { status, problem } = useStoreState();
  const { mode } = useAccess();
  if (mode !== 'server' || status !== 'error' || !problem) return null;
  return (
    <div className="sync-problem notice notice-error" role="alert">
      <CircleAlert size={18} aria-hidden />
      <span>{t(`sync.${problem}`)}</span>
      {problem === 'session' && (
        <a className="button button-small" href={signInUrl()}>
          {t('sync.signIn')}
        </a>
      )}
      {(problem === 'forbidden' || problem === 'invalid') && (
        <button type="button" className="button button-small" onClick={() => void store.reload().catch(() => undefined)}>
          {t('sync.reload')}
        </button>
      )}
    </div>
  );
}

const LINKS = [
  { page: 'overview', icon: LayoutDashboard },
  { page: 'plan', icon: ListChecks },
  { page: 'forecast', icon: ChartLine },
  { page: 'scenarios', icon: GitBranch },
  { page: 'actuals', icon: ReceiptText },
  { page: 'report', icon: FileText },
  { page: 'settings', icon: SettingsIcon },
] as const;

function Header({ page, bar }: { page: Page; bar: SuiteBarState | null }) {
  const { t, language } = useI18n();
  const store = useStore();
  const { mode } = useAccess();
  // The menu button shows only on narrow screens; on others the links are always there.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !menuOpen) return;
    setMenuOpen(false);
    menuButton.current?.focus();
  };
  return (
    <header className={mode === 'server' ? 'app-header app-header-server' : 'app-header'} onKeyDown={onKeyDown}>
      <SuiteLink />
      <button ref={menuButton} type="button" className="icon-button menu-button" aria-expanded={menuOpen} aria-controls="main-nav" aria-label={t('nav.menu')} title={t('nav.menu')} onClick={() => setMenuOpen(!menuOpen)}>
        <Menu size={20} aria-hidden />
      </button>
      <a className="brand" href={href('overview')}>
        <span className="brand-mark" aria-hidden>
          <ArrowLeftRight size={18} />
        </span>
        <span>{t('app.name')}</span>
      </a>
      <nav id="main-nav" className={menuOpen ? 'main-nav open' : 'main-nav'} aria-label={t('nav.main')} onClick={() => setMenuOpen(false)}>
        {LINKS.map(({ page: p, icon: Icon }) => (
          <a key={p} href={href(p)} aria-current={page === p ? 'page' : undefined}>
            <Icon size={16} aria-hidden /> <span>{t(`nav.${p}`)}</span>
          </a>
        ))}
      </nav>
      <div className="header-tools">
        <SaveStatus />
        <UserTools bar={bar} />
        <label className="visually-hidden" htmlFor="app-language">
          {t('common.language')}
        </label>
        <select id="app-language" className="language-select" value={language} onChange={(e) => store.updateSettings((s) => ({ ...s, language: e.target.value as Language }))}>
          {LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {l.toUpperCase()}
            </option>
          ))}
        </select>
      </div>
    </header>
  );
}

function Shell() {
  const page = useRoute();
  const { t, language } = useI18n();
  const store = useStore();
  const notify = useToast();
  const access = useAccess();
  const { conflicts, data } = useStoreState();
  const seenConflicts = useRef(conflicts);
  // The days the other apps are asked about follow the plan's opening date, length and actuals.
  const { openingDate, horizonMonths, actualsThrough } = data.settings;
  const rangeKey = `${openingDate}|${horizonMonths}|${actualsThrough}`;
  // The suite bar only in server mode with SUITE_URL; the bell and banners appear only after a usable answer.
  // The language chosen in the suite is taken into use like with the app's own switch.
  const followLanguage = useCallback((chosen: Language) => store.updateSettings((s) => ({ ...s, language: chosen })), [store]);
  const suite = useSuiteBar(access.suiteBar, language, followLanguage);

  // Server mode: a change made on an older plan was dropped and the plan loaded again.
  useEffect(() => {
    if (conflicts > seenConflicts.current) notify(t('sync.conflict'), 'error');
    seenConflicts.current = conflicts;
  }, [conflicts, notify, t]);

  // Server mode: other people's changes are loaded when the window is shown again.
  useEffect(() => {
    if (!store.shared) return;
    const onVisibility = () => document.visibilityState === 'visible' && void store.refresh();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [store]);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = t('app.name');
    // The app is installed with its name in the page's language.
    document.querySelector('link[rel=manifest]')?.setAttribute('href', language === 'fi' ? './manifest.fi.webmanifest' : './manifest.webmanifest');
  }, [language, t]);

  // Pending changes are written when the tab is hidden or closed.
  useEffect(() => {
    const flush = () => void store.flush();
    const onVisibility = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [store]);

  useEffect(() => {
    window.scrollTo?.(0, 0);
  }, [page]);

  return (
    <LinkedProvider enabled={access.linkedPayments} language={language} rangeKey={rangeKey}>
    <ReceivedProvider enabled={access.receivedPayments} language={language} openingDate={openingDate}>
      <a className="skip-link" href="#main">
        {t('app.skip')}
      </a>
      <Header page={page} bar={suite.bar} />
      <SuiteBanners messages={suite.messages} onDismiss={suite.dismiss} />
      <SyncProblem />
      {access.mode === 'server' && !access.canEdit && (
        <p className="access-note">
          <Eye size={16} aria-hidden /> {t('access.viewer')}
        </p>
      )}
      <main id="main" tabIndex={-1}>
        {page === 'overview' && <OverviewPage />}
        {page === 'plan' && <PlanPage />}
        {page === 'forecast' && <ForecastPage />}
        {page === 'scenarios' && <ScenariosPage />}
        {page === 'actuals' && <ActualsPage />}
        {page === 'report' && <ReportPage />}
        {page === 'settings' && <SettingsPage />}
        {page === 'notFound' && (
          <div className="page">
            <h1>{t('app.notFound')}</h1>
            <a className="button" href={href('overview')}>
              {t('nav.overview')}
            </a>
          </div>
        )}
      </main>
      <SuiteBarAnnouncer text={suite.announcement} />
    </ReceivedProvider>
    </LinkedProvider>
  );
}

function Localized({ children }: { children: ReactNode }) {
  const { data } = useStoreState();
  return <I18nProvider language={data.settings.language}>{children}</I18nProvider>;
}

const openDefault = (language: Language) => AppStore.open(language);
const connectDefault = (language: Language) => AppStore.open(language, new RemoteDatabase(language));

type Phase =
  | { kind: 'loading' }
  | { kind: 'failed'; server: boolean }
  | { kind: 'signIn'; status: AuthStatus }
  | { kind: 'ready'; store: AppStore; access: Access };

interface AppProps {
  /** Opens the browser database (local mode); the tests give an in-memory one. */
  open?: (language: Language) => Promise<AppStore>;
  /** Loads the shared plan from the server (server mode). */
  connect?: (language: Language) => Promise<AppStore>;
  /** Asks the server for its mode; null means local mode. */
  detect?: () => Promise<ServerConfig | null>;
  /** Today's date; the tests and screenshots fix it. */
  today?: string;
}

/**
 * Finds out the mode, then opens the plan saved in this browser or starts a new one (local mode), or signs in and
 * loads the organisation's plan from the server (server mode), and shows the application.
 */
export function App({ open = openDefault, connect = connectDefault, detect = detectServerMode, today }: AppProps) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [language] = useState(browserLanguage);
  /** The language of the screens before the app itself. */
  const [startLanguage, setStartLanguage] = useState(language);
  const [date, setDate] = useState(() => today ?? localIsoDate());

  useEffect(() => {
    let cancelled = false;
    const show = (p: Phase) => !cancelled && setPhase(p);
    void (async () => {
      let server: ServerConfig | null;
      try {
        server = await detect();
      } catch {
        // This browser has used the server, which cannot be reached now.
        return show({ kind: 'failed', server: true });
      }
      if (!server) {
        open(language).then(
          (store) => show({ kind: 'ready', store, access: LOCAL_ACCESS }),
          () => show({ kind: 'failed', server: false }),
        );
        return;
      }
      try {
        const status = await authStatus();
        // A person who comes from the suite brings its language: saved like a choice with the app's own switch, before
        // the first page.
        const chosen = LANGUAGES.find((l) => l === status.language);
        if (chosen) saveLanguage(chosen);
        const first = chosen ?? savedLanguage() ?? language;
        if (!cancelled) setStartLanguage(first);
        if (!status.user) return show({ kind: 'signIn', status });
        show({ kind: 'ready', store: await connect(first), access: serverAccess(status) });
      } catch (e) {
        // The session may have ended between the two requests.
        if (e instanceof RemoteError && e.status === 401) {
          const status = await authStatus().catch(() => null);
          if (status && !status.user) return show({ kind: 'signIn', status });
        }
        show({ kind: 'failed', server: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, connect, detect, language, attempt]);

  // A page left open overnight moves on to the new day.
  useEffect(() => {
    if (today) return;
    const timer = window.setInterval(() => setDate(localIsoDate()), 60_000);
    return () => window.clearInterval(timer);
  }, [today]);

  const t = translator(startLanguage);
  if (phase.kind === 'failed')
    return (
      <div className="startup">
        <CircleAlert size={32} aria-hidden />
        <h1>{phase.server ? t('startup.serverFailedTitle') : t('startup.failedTitle')}</h1>
        <p>{phase.server ? t('startup.serverFailedText') : t('startup.failedText')}</p>
        {phase.server && (
          <button
            type="button"
            className="button"
            onClick={() => {
              setPhase({ kind: 'loading' });
              setAttempt((n) => n + 1);
            }}
          >
            {t('startup.retry')}
          </button>
        )}
      </div>
    );
  if (phase.kind === 'signIn')
    return (
      <I18nProvider language={startLanguage}>
        <SignInPage status={phase.status} />
      </I18nProvider>
    );
  if (phase.kind === 'loading')
    return (
      <div className="startup" aria-busy="true">
        <LoaderCircle size={32} className="spin" aria-hidden />
        <p>{t('startup.loading')}</p>
      </div>
    );
  return (
    <TodayContext.Provider value={date}>
      <AccessProvider value={phase.access}>
        <StoreProvider store={phase.store}>
          <Localized>
            <ToastProvider>
              <Shell />
            </ToastProvider>
          </Localized>
        </StoreProvider>
      </AccessProvider>
    </TodayContext.Provider>
  );
}
