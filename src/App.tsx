import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  ChartLine,
  CircleAlert,
  Cloud,
  CloudOff,
  FileText,
  GitBranch,
  LayoutDashboard,
  ListChecks,
  LoaderCircle,
  ReceiptText,
  Settings as SettingsIcon,
} from 'lucide-react';
import { ToastProvider } from './components/Toasts';
import { localIsoDate } from './domain/dates';
import { LANGUAGES, type Language } from './domain/types';
import { TodayContext } from './hooks';
import { I18nProvider, browserLanguage, translator, useI18n } from './i18n';
import { ActualsPage } from './pages/ActualsPage';
import { ForecastPage } from './pages/ForecastPage';
import { OverviewPage } from './pages/OverviewPage';
import { PlanPage } from './pages/PlanPage';
import { ReportPage } from './pages/ReportPage';
import { ScenariosPage } from './pages/ScenariosPage';
import { SettingsPage } from './pages/SettingsPage';
import { href, useRoute, type Page } from './router';
import { StoreProvider, useStore, useStoreState } from './storage/context';
import { AppStore } from './storage/store';

function SaveStatus() {
  const { t } = useI18n();
  const { status } = useStoreState();
  if (status === 'error')
    return (
      <span className="save-status error" role="alert">
        <CloudOff size={16} aria-hidden /> {t('status.error')}
      </span>
    );
  return (
    <span className="save-status" aria-live="polite">
      {status === 'saving' ? <LoaderCircle size={16} className="spin" aria-hidden /> : <Cloud size={16} aria-hidden />}
      <span className="label">{status === 'saving' ? t('status.saving') : t('status.saved')}</span>
    </span>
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

function Header({ page }: { page: Page }) {
  const { t, language } = useI18n();
  const store = useStore();
  return (
    <header className="app-header">
      <a className="brand" href={href('overview')}>
        <span className="brand-mark" aria-hidden>
          <ArrowLeftRight size={18} />
        </span>
        <span>{t('app.name')}</span>
      </a>
      <nav className="main-nav" aria-label={t('nav.main')}>
        {LINKS.map(({ page: p, icon: Icon }) => (
          <a key={p} href={href(p)} aria-current={page === p ? 'page' : undefined}>
            <Icon size={16} aria-hidden /> <span>{t(`nav.${p}`)}</span>
          </a>
        ))}
      </nav>
      <div className="header-tools">
        <SaveStatus />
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

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = t('app.name');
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
    <>
      <a className="skip-link" href="#main">
        {t('app.skip')}
      </a>
      <Header page={page} />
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
    </>
  );
}

function Localized({ children }: { children: ReactNode }) {
  const { data } = useStoreState();
  return <I18nProvider language={data.settings.language}>{children}</I18nProvider>;
}

const openDefault = (language: Language) => AppStore.open(language);

interface AppProps {
  /** Opens the browser database; the tests give an in-memory one. */
  open?: (language: Language) => Promise<AppStore>;
  /** Today's date; the tests and screenshots fix it. */
  today?: string;
}

type Phase = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; store: AppStore };

/** Opens the plan saved in this browser, or starts a new one, and shows the application. */
export function App({ open = openDefault, today }: AppProps) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [language] = useState(browserLanguage);
  const [date, setDate] = useState(() => today ?? localIsoDate());

  useEffect(() => {
    let cancelled = false;
    open(language).then(
      (store) => !cancelled && setPhase({ kind: 'ready', store }),
      () => !cancelled && setPhase({ kind: 'failed' }),
    );
    return () => {
      cancelled = true;
    };
  }, [open, language]);

  // A page left open overnight moves on to the new day.
  useEffect(() => {
    if (today) return;
    const timer = window.setInterval(() => setDate(localIsoDate()), 60_000);
    return () => window.clearInterval(timer);
  }, [today]);

  const t = translator(language);
  if (phase.kind === 'failed')
    return (
      <div className="startup">
        <CircleAlert size={32} aria-hidden />
        <h1>{t('startup.failedTitle')}</h1>
        <p>{t('startup.failedText')}</p>
      </div>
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
      <StoreProvider store={phase.store}>
        <Localized>
          <ToastProvider>
            <Shell />
          </ToastProvider>
        </Localized>
      </StoreProvider>
    </TodayContext.Provider>
  );
}
