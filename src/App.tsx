import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BarChart3,
  CalendarDays,
  Monitor,
  Moon,
  Receipt,
  Settings,
  ShoppingBag,
  Sun,
  Trophy,
  Users
} from 'lucide-react';
import { db } from './db/schema';
import { seedDatabaseIfEmpty } from './db/seed';
import { useShiftMetrics } from './hooks/useShiftMetrics';
import { evaluateAntiFraudForStations } from './services/hardwareRelayEngine';
import { playEndOfTimeAlert } from './services/persianVoiceService';
import { formatToman, toPersianDigits } from './utils/persian';
import type { Station } from './types/domain';
import {
  CircleShapeIcon,
  CrossShapeIcon,
  PlayStationLogo,
  SquareShapeIcon,
  TriangleShapeIcon
} from './components/PlayStationIcons';
import { Modal } from './components/Modal';
import { StartSessionModal } from './components/StartSessionModal';
import { BoardPage } from './pages/BoardPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { PosPage } from './pages/PosPage';
import { CustomersPage } from './pages/CustomersPage';
import { TournamentsPage } from './pages/TournamentsPage';
import { ShiftReportPage } from './pages/ShiftReportPage';
import { ReservationsPage } from './pages/ReservationsPage';
import { SettingsPage } from './pages/SettingsPage';

type PageKey =
  | 'board'
  | 'checkout'
  | 'pos'
  | 'customers'
  | 'tournaments'
  | 'shift'
  | 'reservations'
  | 'settings';

export function App() {
  const [ready, setReady] = useState(false);
  const [page, setPage] = useState<PageKey>('board');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [startModalStation, setStartModalStation] = useState<Station | null>(null);
  const [startModalOpen, setStartModalOpen] = useState(false);
  const [checkoutSessionId, setCheckoutSessionId] = useState<string | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const settings = useLiveQuery(() => db.appSettings.get('default'), []);
  const metrics = useShiftMetrics(nowMs);

  // راه‌اندازی دیتابیس اولیه
  useEffect(() => {
    seedDatabaseIfEmpty().then(() => setReady(true));
  }, []);

  // اعمال تم روز/شب روی سند
  useEffect(() => {
    const theme = settings?.theme ?? 'night';
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'day' ? '#EEF2F7' : '#07090D');
    }
  }, [settings?.theme]);

  // تیکر زنده ۱ ثانیه‌ای
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // بررسی اتمام زمان سشن‌های پیش‌پرداخت
  useEffect(() => {
    if (!ready) return;
    for (const sess of metrics.activeSessions) {
      if (sess.mode === 'PREPAID_TIME' && sess.prepaidLimitMinutes && sess.status === 'ACTIVE') {
        const elapsedMins = (nowMs - sess.startMs) / 60000;
        if (elapsedMins >= sess.prepaidLimitMinutes) {
          db.sessions.update(sess.id, { status: 'GRACE_PERIOD', updatedAt: nowMs });
          db.stations.update(sess.stationId, { status: 'TIME_UP_GRACE', updatedAt: nowMs });
          if (settings?.voiceAlertEnabled) {
            playEndOfTimeAlert(sess.stationName);
          }
        }
      }
    }
  }, [nowMs, ready, metrics.activeSessions, settings?.voiceAlertEnabled]);

  // مانیتورینگ ضدتقلب هر ۳۰ ثانیه
  useEffect(() => {
    if (!ready || !settings?.antiFraudEnabled) return;
    const interval = setInterval(() => {
      evaluateAntiFraudForStations(
        metrics.stations,
        settings.antiFraudSeconds,
        settings.activeOperatorId,
        settings.activeOperatorName
      );
    }, 30000);
    return () => clearInterval(interval);
  }, [ready, settings, metrics.stations]);

  // میانبرهای کیبورد صندوقدار (F1، F2، F4)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        setStartModalStation(null);
        setStartModalOpen(true);
      } else if (e.key === 'F2') {
        e.preventDefault();
        setPage('pos');
      } else if (e.key === 'F4') {
        e.preventDefault();
        setPage('settings');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleTheme = async () => {
    const next = settings?.theme === 'day' ? 'night' : 'day';
    await db.appSettings.update('default', { theme: next });
  };

  const navItems: { key: PageKey; label: string; icon: React.ReactNode; badge?: number }[] = [
    { key: 'board', label: 'بورد دستگاه‌ها', icon: <Monitor size={20} /> },
    {
      key: 'checkout',
      label: 'تسویه و فاکتور',
      icon: <Receipt size={20} />,
      badge: metrics.activeSessions.length || undefined
    },
    {
      key: 'pos',
      label: 'صندوق بوفه',
      icon: <ShoppingBag size={20} />,
      badge: metrics.qrOrders.length || undefined
    },
    { key: 'customers', label: 'مشتریان و کیف پول', icon: <Users size={20} /> },
    { key: 'tournaments', label: 'تورنمنت‌ها', icon: <Trophy size={20} /> },
    { key: 'shift', label: 'گزارش شیفت', icon: <BarChart3 size={20} /> },
    {
      key: 'reservations',
      label: 'رزروها',
      icon: <CalendarDays size={20} />,
      badge: metrics.confirmedReservations.length || undefined
    },
    { key: 'settings', label: 'تعرفه‌ها و تنظیمات', icon: <Settings size={20} /> }
  ];

  if (!ready) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16 }}>
        در حال بارگذاری پایگاه‌داده آفلاین گیم‌نت پرو...
      </div>
    );
  }

  return (
    <>
      <header className="app-header">
        <div className="brand">
          <PlayStationLogo className="ps-logo" />
          <div>
            <h1 className="brand-title">
              {settings?.venueName ?? 'گیم‌نت پرو'}
              <span className="brand-sub">
                بورد زنده دستگاه‌ها — {metrics.activeShift?.title ?? 'شیفت فعال'} ({settings?.activeOperatorName ?? 'صندوقدار'})
              </span>
            </h1>
          </div>
        </div>

        <div className="head-meta">
          <span className="chip">
            فروش شیفت <b className="num">{formatToman(metrics.totalShiftRevenueToman)}</b>
          </span>
          <span className="chip">
            اشغال{' '}
            <b className="num">
              {toPersianDigits(metrics.occupiedCount)} از {toPersianDigits(metrics.totalStationsCount)}
            </b>
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={toggleTheme}>
            {settings?.theme === 'day' ? <Moon size={16} /> : <Sun size={16} />}
            {settings?.theme === 'day' ? 'حالت شب' : 'حالت روز'}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setStartModalStation(null);
              setStartModalOpen(true);
            }}
          >
            + شروع بازی جدید
          </button>
        </div>
      </header>

      <div className="app-layout">
        <nav className="side-nav" aria-label="منوی اصلی">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`side-nav-btn ${page === item.key ? 'active' : ''}`}
              onClick={() => setPage(item.key)}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.badge ? <span className="side-badge num">{toPersianDigits(item.badge)}</span> : null}
            </button>
          ))}
        </nav>

        <main style={{ minWidth: 0 }}>
          {page === 'board' && (
            <BoardPage
              nowMs={nowMs}
              metrics={metrics}
              onOpenStartModal={(station) => {
                setStartModalStation(station);
                setStartModalOpen(true);
              }}
              onGoToCheckout={(sessionId) => {
                setCheckoutSessionId(sessionId);
                setPage('checkout');
              }}
              onGoToReservations={() => setPage('reservations')}
              onGoToPos={() => setPage('pos')}
            />
          )}
          {page === 'checkout' && (
            <CheckoutPage
              nowMs={nowMs}
              selectedSessionId={checkoutSessionId}
              onSelectSession={setCheckoutSessionId}
              metrics={metrics}
            />
          )}
          {page === 'pos' && <PosPage metrics={metrics} />}
          {page === 'customers' && <CustomersPage />}
          {page === 'tournaments' && <TournamentsPage />}
          {page === 'shift' && <ShiftReportPage metrics={metrics} />}
          {page === 'reservations' && (
            <ReservationsPage metrics={metrics} onConvertedToSession={() => setPage('board')} />
          )}
          {page === 'settings' && <SettingsPage settings={settings} onToggleTheme={toggleTheme} />}
        </main>
      </div>

      {/* ناوبری پایین موبایل (۵ آیتم با اشکال DualSense) */}
      <nav className="mobile-bottom-nav" aria-label="ناوبری موبایل">
        <button type="button" className={`mobile-nav-btn ${page === 'board' ? 'active' : ''}`} onClick={() => setPage('board')}>
          <TriangleShapeIcon size={16} />
          <span>بورد</span>
        </button>
        <button type="button" className={`mobile-nav-btn ${page === 'checkout' ? 'active' : ''}`} onClick={() => setPage('checkout')}>
          <CircleShapeIcon size={16} />
          <span>تسویه</span>
        </button>
        <button type="button" className={`mobile-nav-btn ${page === 'pos' ? 'active' : ''}`} onClick={() => setPage('pos')}>
          <SquareShapeIcon size={16} />
          <span>بوفه</span>
        </button>
        <button type="button" className={`mobile-nav-btn ${page === 'customers' ? 'active' : ''}`} onClick={() => setPage('customers')}>
          <Users size={16} />
          <span>مشتریان</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${['tournaments', 'shift', 'reservations', 'settings'].includes(page) ? 'active' : ''}`}
          onClick={() => setMoreMenuOpen(true)}
        >
          <CrossShapeIcon size={16} />
          <span>بیشتر</span>
        </button>
      </nav>

      <Modal open={moreMenuOpen} title="سایر بخش‌ها" onClose={() => setMoreMenuOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {navItems
            .filter((i) => ['reservations', 'shift', 'tournaments', 'settings'].includes(i.key))
            .map((item) => (
              <button
                key={item.key}
                type="button"
                className="btn btn-ghost"
                style={{ justifyContent: 'flex-start' }}
                onClick={() => {
                  setPage(item.key);
                  setMoreMenuOpen(false);
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
        </div>
      </Modal>

      <StartSessionModal
        open={startModalOpen}
        initialStation={startModalStation}
        onClose={() => {
          setStartModalOpen(false);
          setStartModalStation(null);
        }}
      />
    </>
  );
}
export default App;
