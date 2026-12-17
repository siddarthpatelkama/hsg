import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Camera,
  ChevronDown,
  Clock3,
  Command,
  Compass,
  Database,
  EyeOff,
  Fingerprint,
  LayoutDashboard,
  Map,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type { PublicAnalyticsSummary } from '../types/domain';
import { dataClient } from '../services/dataClient';
import { startFirebasePerfTrace } from '../services/firebaseClient';
import {
  formatHHMMTo12Hour,
  getIstDateString,
} from '../services/monthlyReport';
import { TelanganaFootprintMapCard } from '../components/analytics/TelanganaFootprintMapCard';

export interface PublicAnalyticsPageProps {
  onNavigateHome: () => void;
  onOpenLegal?: (doc: 'privacy' | 'terms') => void;
}

function formatHour(hour24: number): string {
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 || 12;
  return hour12 + ' ' + period;
}

function safePercent(value: number | undefined): number {
  return Math.max(0, Math.min(100, Number(value) || 0));
}

function formatNumber(value: number | undefined): string {
  return (value ?? 0).toLocaleString('en-IN');
}

export const PublicAnalyticsPage: React.FC<PublicAnalyticsPageProps> = ({
  onNavigateHome,
  onOpenLegal,
}) => {
  const [selectedMonth, setSelectedMonth] = useState(() =>
    getIstDateString().slice(0, 7)
  );
  const [summary, setSummary] = useState<PublicAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cleanView, setCleanView] = useState(false);
  const [activeDayIndex, setActiveDayIndex] = useState<number | null>(null);
  const [activeSection, setActiveSection] = useState('overview');
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [commandIndex, setCommandIndex] = useState(0);
  const commandInputRef = useRef<HTMLInputElement>(null);

  const loadAnalytics = useCallback(async (month: string) => {
    setLoading(true);
    setError(null);
    const trace = startFirebasePerfTrace('public_analytics_fetch');
    try {
      const result = await dataClient.getPublicAnalyticsSummary(month);
      setSummary(result);
      setActiveDayIndex(
        result.daily_pulse.length > 0 ? result.daily_pulse.length - 1 : null
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load the aggregated operations report.'
      );
    } finally {
      trace.stop();
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAnalytics(selectedMonth);
  }, [loadAnalytics, selectedMonth]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const previousTitle = document.title;
    document.title = 'Field Signal · HSG Telangana Operations';
    return () => {
      document.title = previousTitle;
    };
  }, []);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandQuery('');
        setCommandIndex(0);
        setCommandOpen(true);
      } else if (event.key === 'Escape') {
        setCommandOpen(false);
      }
    };
    window.addEventListener('keydown', onShortcut, true);
    return () => window.removeEventListener('keydown', onShortcut, true);
  }, []);

  useEffect(() => {
    if (commandOpen) {
      window.requestAnimationFrame(() => commandInputRef.current?.focus());
    }
  }, [commandOpen]);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const current = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (current) setActiveSection(current.target.id);
      },
      { rootMargin: '-16% 0px -69% 0px', threshold: [0, 0.1, 0.35] }
    );
    ['overview', 'attendance', 'districts', 'verification', 'systems'].forEach(
      (id) => {
        const node = document.getElementById(id);
        if (node) observer.observe(node);
      }
    );
    return () => observer.disconnect();
  }, []);

  const kpis = summary?.kpis;
  const dailyPulse = summary?.daily_pulse ?? [];
  const districtRows = summary?.district_summary ?? [];
  const hourlyCadence = summary?.hourly_cadence ?? [];
  const totalAppSessions =
    (kpis?.app_opens_month ?? 0) + (kpis?.app_resumes_month ?? 0);
  const maxDailyCheckins = useMemo(
    () => Math.max(1, ...dailyPulse.map((day) => day.checkins)),
    [dailyPulse]
  );
  const maxHourlyActivity = useMemo(
    () =>
      Math.max(
        1,
        ...hourlyCadence.map((slot) =>
          Math.max(slot.checkins, slot.checkouts)
        )
      ),
    [hourlyCadence]
  );
  const activeDay = useMemo(() => {
    if (!dailyPulse.length) return null;
    const index =
      activeDayIndex !== null &&
      activeDayIndex >= 0 &&
      activeDayIndex < dailyPulse.length
        ? activeDayIndex
        : dailyPulse.length - 1;
    return dailyPulse[index] ?? null;
  }, [activeDayIndex, dailyPulse]);

  const jumpTo = (id: string) => {
    setCommandOpen(false);
    setActiveSection(id);
    if (id === 'systems') {
      document.getElementById('systems')?.setAttribute('open', '');
    }
    document.getElementById(id)?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  const openCommand = () => {
    setCommandQuery('');
    setCommandIndex(0);
    setCommandOpen(true);
  };

  const actions = [
    {
      label: 'Overview',
      detail: 'Return to the field signal',
      icon: LayoutDashboard,
      run: () => jumpTo('overview'),
    },
    {
      label: 'Attendance rhythm',
      detail: 'See completed and pending shifts',
      icon: Activity,
      run: () => jumpTo('attendance'),
    },
    {
      label: 'District atlas',
      detail: 'Explore the Telangana coverage map',
      icon: Map,
      run: () => jumpTo('districts'),
    },
    {
      label: 'Verification quality',
      detail: 'Camera, geofence, and liveness metrics',
      icon: ShieldCheck,
      run: () => jumpTo('verification'),
    },
    {
      label: 'System and security signals',
      detail: 'Alerts, telemetry, and device readiness',
      icon: Database,
      run: () => jumpTo('systems'),
    },
    {
      label: 'Choose another month',
      detail: 'Change the report period',
      icon: CalendarDays,
      run: () => {
        setCommandOpen(false);
        window.setTimeout(
          () => document.getElementById('field-month')?.focus(),
          0
        );
      },
    },
    {
      label: 'Refresh live data',
      detail: 'Fetch an updated aggregate snapshot',
      icon: RefreshCw,
      run: () => {
        setCommandOpen(false);
        void loadAnalytics(selectedMonth);
      },
    },
    {
      label: 'Open attendance portal',
      detail: 'Return to sign in',
      icon: ArrowLeft,
      run: () => {
        setCommandOpen(false);
        onNavigateHome();
      },
    },
  ];
  const filteredActions = actions.filter((action) =>
    (action.label + ' ' + action.detail)
      .toLowerCase()
      .includes(commandQuery.trim().toLowerCase())
  );

  const navGroups = [
    {
      label: 'FIELD OPERATIONS',
      items: [
        { id: 'overview', label: 'Field signal', icon: Compass },
        { id: 'attendance', label: 'Attendance rhythm', icon: Activity },
      ],
    },
    {
      label: 'TERRITORY',
      items: [{ id: 'districts', label: 'District atlas', icon: Map }],
    },
    {
      label: 'TRUST & SYSTEMS',
      items: [
        { id: 'verification', label: 'Verification', icon: ShieldCheck },
        { id: 'systems', label: 'System health', icon: Database },
      ],
    },
  ];

  const navButtonClass = (id: string) =>
    'field-nav-link ' + (activeSection === id ? 'is-active' : '');

  const checkinCount = kpis?.total_checkins ?? 0;
  const completedCount = kpis?.completed_shifts ?? 0;
  const pendingCount = kpis?.pending_checkout_count ?? 0;
  const completionRate = safePercent(kpis?.shift_completion_rate_pct);

  return (
    <div className="safe-page-shell field-observatory" data-testid="public-analytics-page">
      {!cleanView && (
        <header className="field-topbar">
          <div className="field-topbar-inner">
            <div className="field-brand">
              <span className="field-crest">
                <img
                  src="/logos/hsg-telangana-logo.png"
                  alt="Hindustan Scouts & Guides Telangana"
                />
              </span>
              <span className="field-brand-copy">
                <strong>HSG / TELANGANA</strong>
                <span>FIELD SIGNAL · OPERATIONS</span>
              </span>
            </div>

            <button
              type="button"
              data-testid="analytics-command-search"
              className="field-command-trigger"
              aria-label="Search report actions. Press Command-K or Control-K."
              onClick={openCommand}
            >
              <Search className="h-4 w-4" />
              <span>Find a signal or action</span>
              <span className="field-shortcuts">
                <kbd>⌘ K</kbd>
                <kbd>Ctrl K</kbd>
              </span>
            </button>

            <div className="field-topbar-actions">
              <label htmlFor="field-month" className="sr-only">
                Select analytics month
              </label>
              <input
                id="field-month"
                type="month"
                value={selectedMonth}
                onChange={(event) => setSelectedMonth(event.target.value)}
                className="field-month-input"
              />
              <button
                type="button"
                aria-label="Refresh public analytics"
                onClick={() => void loadAnalytics(selectedMonth)}
                disabled={loading}
                className="field-icon-button"
                title="Refresh live analytics"
              >
                <RefreshCw className={loading ? 'animate-spin' : ''} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                data-testid="toggle-screenshot-mode-btn"
                onClick={() => setCleanView(true)}
                className="field-icon-button field-clean-button"
                title="Hide navigation for a presentation view"
              >
                <EyeOff />
                <span>Present</span>
              </button>
              <button
                type="button"
                data-testid="public-analytics-portal-btn"
                onClick={onNavigateHome}
                className="field-portal-button"
              >
                <ArrowLeft />
                <span>Portal</span>
              </button>
            </div>
          </div>
        </header>
      )}

      {!cleanView && (
        <div className="field-mobile-nav">
          <nav aria-label="Analytics sections">
            {navGroups.flatMap((group) => group.items).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => jumpTo(item.id)}
                  className={navButtonClass(item.id)}
                >
                  <Icon />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      )}

      {cleanView && (
        <button
          type="button"
          data-testid="exit-screenshot-mode-btn"
          className="field-return-control"
          onClick={() => setCleanView(false)}
        >
          <Compass className="h-4 w-4" />
          Show controls
        </button>
      )}

      <div className="field-layout">
        {!cleanView && (
          <aside className="field-sidebar">
            <nav aria-label="Field Signal navigation" className="field-sidebar-inner">
              <div className="field-sidebar-heading">
                <span className="field-live-marker" />
                <span>LIVE REPORT</span>
                <span className="field-sidebar-period">{selectedMonth}</span>
              </div>

              {navGroups.map((group) => (
                <div className="field-nav-group" key={group.label}>
                  <p>{group.label}</p>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => jumpTo(item.id)}
                        className={navButtonClass(item.id)}
                      >
                        <Icon />
                        <span>{item.label}</span>
                        <ArrowRight className="field-nav-arrow" />
                      </button>
                    );
                  })}
                </div>
              ))}

              <div className="field-sidebar-note">
                <span>DATA PROMISE</span>
                <p>Statewide aggregates. Personal attendance details stay private.</p>
              </div>
            </nav>
          </aside>
        )}

        <main className="field-main">
          {error && (
            <div role="alert" className="field-alert field-alert-error">
              {error}
            </div>
          )}
          {summary && !summary.available && summary.error && (
            <div
              role="status"
              data-testid="public-analytics-migration-notice"
              className="field-alert field-alert-warn"
            >
              {summary.error}
            </div>
          )}

          <section id="overview" className="field-intro">
            <div className="field-intro-topline">
              <span className="field-kicker">
                <span className="field-live-marker" />
                TELANGANA · FIELD OBSERVATORY
              </span>
              <span className="sr-only">Telangana Operations &amp; App Usage Analytics</span>
              <span className="field-report-code">
                REPORT 01 <span>/</span> {selectedMonth}
              </span>
            </div>

            <div className="field-intro-content">
              <div className="field-intro-copy">
                <h1>
                  Every field day,
                  <br />
                  <em>in clear focus.</em>
                </h1>
                <p>
                  Attendance, territory, and verification signals from across the
                  Telangana field network.
                </p>
                {summary?.generated_at_ist && (
                  <div className="field-updated">
                    <span className="field-updated-dot" />
                    Snapshot refreshed {summary.generated_at_ist} IST
                  </div>
                )}
              </div>

              <div className="field-intro-actions">
                <details className="field-rules">
                  <summary>
                    <Clock3 />
                    <span>
                      IST attendance window
                      <small>
                        {formatHHMMTo12Hour(summary?.checkin_cutoff_ist ?? '09:30')}
                        {' '}check-in ·{' '}
                        {formatHHMMTo12Hour(summary?.full_day_checkout_after_ist ?? '15:30')}
                        {' '}full day
                      </small>
                    </span>
                    <ChevronDown />
                  </summary>
                  <div className="field-rules-popover">
                    <span>Working days</span>
                    <strong>{summary?.working_days_mode === 'mon_fri' ? 'Monday–Friday' : 'Monday–Saturday'}</strong>
                    <span>Telemetry retention</span>
                    <strong>{summary?.telemetry_retention_days ?? 30} days</strong>
                  </div>
                </details>
                <button
                  type="button"
                  onClick={() => jumpTo('attendance')}
                  className="field-cta analytics-cta"
                >
                  <span className="field-cta-label">
                    <span className="field-cta-default">Explore attendance</span>
                    <span className="field-cta-win">See what your team achieved</span>
                  </span>
                  <Send className="field-cta-plane" />
                </button>
              </div>
            </div>

            <div className="field-intro-foot">
              <span><i /> 5 live data streams</span>
              <span>attendance · schools · telemetry · devices · security</span>
            </div>
          </section>

          {loading && !summary ? (
            <section data-testid="public-analytics-skeleton" className="field-skeleton">
              <div />
              <div />
              <div />
            </section>
          ) : (
            <>
              <section className="field-signal-grid" aria-label="Statewide field signal">
                <article className="field-panel field-completion-panel">
                  <div className="field-panel-topline">
                    <span><b>01</b> ATTENDANCE SIGNAL</span>
                    <span className="field-live-label">LIVE / {selectedMonth}</span>
                  </div>
                  <div className="field-completion-body">
                    <div className="field-completion-copy">
                      <p className="field-overline">MONTHLY SHIFT COMPLETION</p>
                      <div className="field-rate-row">
                        <strong data-testid="public-kpi-shift-completion">
                          {checkinCount > 0 ? completionRate.toFixed(1).replace(/\.0$/, '') : '—'}<small>%</small>
                        </strong>
                      </div>
                      <p className="field-completion-caption">
                        {formatNumber(completedCount)} of {formatNumber(checkinCount)} check-ins are closed.
                      </p>
                      <div className="field-completion-rail" aria-label="Completed and pending checkout totals">
                        <span
                          className="field-rail-complete"
                          style={{ width: (checkinCount > 0 ? completedCount / checkinCount : 0) * 100 + '%' }}
                        />
                        <span
                          className="field-rail-pending"
                          style={{ width: (checkinCount > 0 ? pendingCount / checkinCount : 0) * 100 + '%' }}
                        />
                      </div>
                      <div className="field-completion-legend">
                        <span><i className="is-complete" /> {formatNumber(completedCount)} completed</span>
                        <span><i className="is-pending" /> {formatNumber(pendingCount)} pending checkout</span>
                      </div>
                    </div>

                    <div
                      className="field-progress-ring"
                      role="img"
                      aria-label={checkinCount > 0
                        ? completionRate.toFixed(1) + ' percent of shifts completed'
                        : 'No check-ins recorded for this month'}
                    >
                      <svg viewBox="0 0 100 100" aria-hidden="true">
                        <circle className="field-ring-track" cx="50" cy="50" r="44" />
                        <circle
                          className="field-ring-value"
                          cx="50"
                          cy="50"
                          r="44"
                          style={{
                            strokeDashoffset: 276.46 * (1 - Math.max(0, Math.min(completionRate, 100)) / 100),
                          }}
                        />
                      </svg>
                      <div>
                        <span>{formatNumber(checkinCount)}</span>
                        <small>CHECK-INS</small>
                      </div>
                    </div>
                  </div>
                  <div className="field-signal-foot">
                    <span><Zap /> {kpis?.working_days_elapsed ?? 0} working days elapsed</span>
                    <span>
                      {pendingCount > 0 ? pendingCount + ' checkout' + (pendingCount === 1 ? '' : 's') + ' still open' : 'All checkouts closed'}
                    </span>
                  </div>
                </article>

                <article className="field-panel field-footprint-panel">
                  <div className="field-panel-topline">
                    <span><b>02</b> FIELD FOOTPRINT</span>
                    <span className="field-outline-mark">HSG / TS</span>
                  </div>
                  <div className="field-footprint-lead">
                    <strong data-testid="public-kpi-campuses">
                      {formatNumber(kpis?.active_schools)}
                    </strong>
                    <span>active campuses<br />in the field network</span>
                  </div>
                  <div className="field-footprint-rule" />
                  <div className="field-footprint-stats">
                    <div>
                      <Users />
                      <strong>{formatNumber(kpis?.approved_staff)}</strong>
                      <span>approved staff</span>
                    </div>
                    <div>
                      <Map />
                      <strong>{formatNumber(kpis?.districts_covered)}</strong>
                      <span>districts covered</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="field-text-link"
                    onClick={() => jumpTo('districts')}
                  >
                    Explore the district atlas <ArrowRight />
                  </button>
                </article>
              </section>

              <section id="attendance" className="field-panel field-section scroll-mt-24">
                <div className="field-section-heading">
                  <div>
                    <p className="field-overline">03 / RECENT 14 ACTIVE DATES</p>
                    <h2>Attendance has a rhythm.</h2>
                    <p>
                      Completed shifts and checkouts still waiting to close.
                      Select a day to inspect its statewide totals.
                    </p>
                  </div>
                  <div className="field-chart-legend">
                    <span><i className="is-complete" /> Closed</span>
                    <span><i className="is-pending" /> Pending out</span>
                  </div>
                </div>

                {activeDay && (
                  <div className="field-selected-day">
                    <span className="field-selected-date">{activeDay.date}</span>
                    <span>{activeDay.checkins} check-ins</span>
                    <span>{activeDay.completed_shifts} completed</span>
                    <span>{activeDay.on_time} on time</span>
                    <span>{activeDay.pending_checkout} pending checkout</span>
                  </div>
                )}

                {dailyPulse.length === 0 ? (
                  <div className="field-empty-state">
                    No attendance activity has been recorded for {selectedMonth}.
                  </div>
                ) : (
                  <div className="field-daily-chart" aria-label="Daily attendance totals">
                    {dailyPulse.map((day, index) => {
                      const completedHeight = day.completed_shifts > 0
                        ? Math.max(8, Math.round((day.completed_shifts / maxDailyCheckins) * 114))
                        : 2;
                      const pendingHeight = day.pending_checkout > 0
                        ? Math.max(7, Math.round((day.pending_checkout / maxDailyCheckins) * 114))
                        : 2;
                      const selected = activeDay?.date === day.date;
                      const label =
                        day.date + ': ' + day.checkins + ' check-ins, ' +
                        day.completed_shifts + ' completed, ' +
                        day.pending_checkout + ' pending checkout';
                      return (
                        <button
                          key={day.date}
                          type="button"
                          aria-label={label}
                          aria-pressed={selected}
                          onFocus={() => setActiveDayIndex(index)}
                          onMouseEnter={() => setActiveDayIndex(index)}
                          onClick={() => setActiveDayIndex(index)}
                          className={'field-day-column ' + (selected ? 'is-selected' : '')}
                        >
                          <span className="field-day-count">{day.checkins}</span>
                          <span className="field-day-bars">
                            <i className="field-day-complete" style={{ height: completedHeight + 'px' }} />
                            <i className="field-day-pending" style={{ height: pendingHeight + 'px' }} />
                          </span>
                          <span className="field-day-label">{day.date.slice(5)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <details className="field-breakdown">
                  <summary>
                    <span>Shift outcomes</span>
                    <span className="field-breakdown-preview">
                      {formatNumber(kpis?.full_day_shifts)} full day ·{' '}
                      {formatNumber(kpis?.half_day_shifts)} half day
                      <ChevronDown />
                    </span>
                  </summary>
                  <div className="field-breakdown-values">
                    <div><span>Full day</span><strong>{formatNumber(kpis?.full_day_shifts)}</strong></div>
                    <div><span>Half day</span><strong>{formatNumber(kpis?.half_day_shifts)}</strong></div>
                    <div><span>DOC closures approved</span><strong>{formatNumber(kpis?.approved_doc_count)}</strong></div>
                  </div>
                </details>
              </section>

              <section id="districts" className="field-district-section scroll-mt-24">
                <div className="field-section-title">
                  <p className="field-overline">04 / TERRITORY</p>
                  <div>
                    <h2>The district atlas.</h2>
                    <span>33 Telangana districts · live campus and punch activity</span>
                  </div>
                </div>
                <TelanganaFootprintMapCard
                  districtRows={districtRows}
                  selectedMonth={selectedMonth}
                />
              </section>

              <section id="verification" className="field-verification-section scroll-mt-24">
                <div className="field-section-title">
                  <p className="field-overline">05 / TRUST SIGNALS</p>
                  <div>
                    <h2>Verification, at a glance.</h2>
                    <span>Signals that protect the integrity of a field punch.</span>
                  </div>
                </div>

                <div className="field-verification-grid">
                  <article className="field-panel field-quality-panel">
                    <div className="field-mini-title">
                      <span className="field-mini-icon"><ShieldCheck /></span>
                      <div>
                        <h3>Location confidence</h3>
                        <p>Geofence and punctuality quality</p>
                      </div>
                    </div>
                    <div className="field-quality-stat">
                      <strong data-testid="public-kpi-geofence">
                        {checkinCount > 0 ? (kpis?.geofence_compliance_pct ?? 0) + '%' : '—'}
                      </strong>
                      <span>inside perimeter</span>
                    </div>
                    <div className="field-quality-track">
                      <i style={{ width: safePercent(kpis?.geofence_compliance_pct) + '%' }} />
                    </div>
                    <div className="field-quality-row">
                      <span>On-time check-ins</span>
                      <strong>{checkinCount > 0 ? (kpis?.on_time_rate_pct ?? 0) + '%' : '—'}</strong>
                    </div>
                    <div className="field-quality-row">
                      <span>Median GPS accuracy</span>
                      <strong>
                        {kpis?.median_gps_accuracy_m == null
                          ? 'No reading'
                          : '±' + formatNumber(kpis.median_gps_accuracy_m) + ' m'}
                      </strong>
                    </div>
                    <div className="field-quality-row">
                      <span>Offline sealed punches</span>
                      <strong>{formatNumber(kpis?.offline_sealed_punches)}</strong>
                    </div>
                    <div className="field-quality-note">
                      <Fingerprint />
                      {formatNumber(kpis?.ai_liveness_verified)} AI liveness checks passed
                    </div>
                  </article>

                  <article className="field-panel field-device-panel">
                    <div className="field-mini-title">
                      <span className="field-mini-icon field-mini-icon-amber"><Smartphone /></span>
                      <div>
                        <h3>App heartbeat</h3>
                        <p>Monthly usage and verification activity</p>
                      </div>
                    </div>
                    <div className="field-device-totals" data-testid="app-usage-metrics-grid">
                      <div>
                        <span>Sessions</span>
                        <strong data-testid="public-kpi-app-usage">{formatNumber(totalAppSessions)}</strong>
                        <small>{formatNumber(kpis?.app_opens_month)} opens · {formatNumber(kpis?.app_resumes_month)} resumes</small>
                      </div>
                      <div>
                        <span>Camera opened</span>
                        <strong>{formatNumber(kpis?.camera_opens_month)}</strong>
                        <small>{formatNumber(kpis?.camera_cancels_month)} cancelled</small>
                      </div>
                    </div>

                    <div className="field-quality-block">
                      <div className="field-quality-row">
                        <span><Camera /> Capture completion</span>
                        <strong>{kpis?.camera_opens_month ? (kpis.camera_completion_rate_pct ?? 0) + '%' : '—'}</strong>
                      </div>
                      <div className="field-quality-track field-quality-track-amber">
                        <i style={{ width: safePercent(kpis?.camera_completion_rate_pct) + '%' }} />
                      </div>
                      <div className="field-quality-row">
                        <span>Session exit capture</span>
                        <strong>{kpis?.app_opens_month || kpis?.app_resumes_month ? (kpis?.exit_capture_rate_pct ?? 0) + '%' : '—'}</strong>
                      </div>
                      <div className="field-quality-track field-quality-track-blue">
                        <i style={{ width: safePercent(kpis?.exit_capture_rate_pct) + '%' }} />
                      </div>
                    </div>
                  </article>
                </div>
              </section>

              {hourlyCadence.length > 0 && (
                <section className="field-panel field-hourly-section">
                  <div className="field-section-heading field-hourly-heading">
                    <div>
                      <p className="field-overline">06 / PUNCH WINDOW · IST</p>
                      <h2>When the field wakes up.</h2>
                      <p>Check-ins and check-outs, hour by hour from 07:00 to 19:00.</p>
                    </div>
                    <div className="field-chart-legend">
                      <span><i className="is-checkin" /> In</span>
                      <span><i className="is-checkout" /> Out</span>
                    </div>
                  </div>
                  <div className="field-hourly-chart" aria-label="Hourly check-in and check-out cadence">
                    {hourlyCadence.map((slot) => {
                      const checkinHeight = slot.checkins
                        ? Math.max(5, Math.round((slot.checkins / maxHourlyActivity) * 70))
                        : 2;
                      const checkoutHeight = slot.checkouts
                        ? Math.max(5, Math.round((slot.checkouts / maxHourlyActivity) * 70))
                        : 2;
                      const label =
                        formatHour(slot.hour_ist) + ': ' + slot.checkins +
                        ' check-ins, ' + slot.checkouts + ' check-outs';
                      return (
                        <div
                          key={slot.hour_ist}
                          className="field-hour-column"
                          role="img"
                          aria-label={label}
                          title={label}
                        >
                          <span className="field-hour-bars">
                            <i className="field-hour-in" style={{ height: checkinHeight + 'px' }} />
                            <i className="field-hour-out" style={{ height: checkoutHeight + 'px' }} />
                          </span>
                          <span>{formatHour(slot.hour_ist)}</span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              <details id="systems" className="field-panel field-systems-panel scroll-mt-24">
                <summary>
                  <span className="field-systems-summary">
                    <span className="field-mini-icon field-mini-icon-red">
                      {(kpis?.open_security_alerts ?? 0) > 0 ? <ShieldAlert /> : <BadgeCheck />}
                    </span>
                    <span>
                      <strong>System &amp; security signals</strong>
                      <small>
                        {(kpis?.open_security_alerts ?? 0) > 0
                          ? (kpis?.open_security_alerts ?? 0) + ' open alerts need review'
                          : 'No open security alerts in ' + selectedMonth}
                      </small>
                    </span>
                  </span>
                  <ChevronDown className="field-accordion-chevron" />
                </summary>
                <div className="field-systems-content">
                  <div className="field-system-stat">
                    <span>Open alerts · this month</span>
                    <strong className={(kpis?.open_security_alerts ?? 0) > 0 ? 'text-amber-300' : 'text-emerald-300'}>
                      {formatNumber(kpis?.open_security_alerts)}
                    </strong>
                  </div>
                  <div className="field-system-stat">
                    <span>Resolved alerts · this month</span>
                    <strong>{formatNumber(kpis?.resolved_security_alerts)}</strong>
                  </div>
                  <div className="field-system-stat">
                    <span>Push-enabled devices</span>
                    <strong>{formatNumber(kpis?.push_enabled_devices)}</strong>
                  </div>
                  <div className="field-system-stat">
                    <span>Live telemetry events</span>
                    <strong>{formatNumber(kpis?.telemetry_hot_events)}</strong>
                  </div>
                  <div className="field-system-stat">
                    <span>Daily + monthly rollups</span>
                    <strong>
                      {formatNumber((kpis?.daily_summary_rows ?? 0) + (kpis?.monthly_summary_rows ?? 0))}
                    </strong>
                  </div>
                  <div className="field-system-stat">
                    <span>Telemetry retention</span>
                    <strong>{formatNumber(summary?.telemetry_retention_days)} days</strong>
                  </div>
                </div>
              </details>
            </>
          )}

          {!cleanView && (
            <footer className="field-footer">
              <p>
                Live aggregate report · Personal names, email addresses, HSG IDs,
                selfies, and precise coordinates are excluded.
              </p>
              <nav aria-label="Analytics footer links">
                <a
                  href="/privacy"
                  onClick={(event) => {
                    if (onOpenLegal) {
                      event.preventDefault();
                      onOpenLegal('privacy');
                    }
                  }}
                >
                  Privacy
                </a>
                <a
                  href="/terms"
                  onClick={(event) => {
                    if (onOpenLegal) {
                      event.preventDefault();
                      onOpenLegal('terms');
                    }
                  }}
                >
                  Terms
                </a>
                <a
                  href="/"
                  onClick={(event) => {
                    event.preventDefault();
                    onNavigateHome();
                  }}
                >
                  Portal
                </a>
              </nav>
            </footer>
          )}
        </main>
      </div>

      {commandOpen && (
        <div
          className="field-command-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCommandOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="field-command-heading"
            className="field-command-dialog"
          >
            <div className="field-command-search-row">
              <Search />
              <label id="field-command-heading" className="sr-only">
                Find a report section or action
              </label>
              <input
                ref={commandInputRef}
                value={commandQuery}
                onChange={(event) => {
                  setCommandQuery(event.target.value);
                  setCommandIndex(0);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' && filteredActions.length) {
                    event.preventDefault();
                    setCommandIndex((index) => (index + 1) % filteredActions.length);
                  } else if (event.key === 'ArrowUp' && filteredActions.length) {
                    event.preventDefault();
                    setCommandIndex((index) => (index - 1 + filteredActions.length) % filteredActions.length);
                  } else if (event.key === 'Enter' && filteredActions[commandIndex]) {
                    event.preventDefault();
                    filteredActions[commandIndex].run();
                  }
                }}
                placeholder="Search the field report…"
                aria-label="Search report actions"
              />
              <kbd className="field-dialog-shortcut"><Command /> K</kbd>
              <button
                type="button"
                aria-label="Close quick actions"
                onClick={() => setCommandOpen(false)}
                className="field-dialog-close"
              >
                <X />
              </button>
            </div>

            <div className="field-command-results" role="listbox" aria-label="Quick actions">
              <p>QUICK ACTIONS</p>
              {filteredActions.length ? filteredActions.map((action, index) => {
                const Icon = action.icon;
                return (
                  <button
                    key={action.label}
                    type="button"
                    role="option"
                    aria-selected={commandIndex === index}
                    onMouseEnter={() => setCommandIndex(index)}
                    onClick={action.run}
                    className={commandIndex === index ? 'is-highlighted' : ''}
                  >
                    <span className="field-action-icon"><Icon /></span>
                    <span className="field-action-copy">
                      <strong>{action.label}</strong>
                      <small>{action.detail}</small>
                    </span>
                    <ArrowRight />
                  </button>
                );
              }) : (
                <div className="field-command-empty">
                  No matching action. Try “attendance” or “district”.
                </div>
              )}
            </div>
            <div className="field-command-foot">
              <span>Navigate the report without losing your place.</span>
              <span><kbd>↑</kbd><kbd>↓</kbd> move <kbd>↵</kbd> open <kbd>Esc</kbd> close</span>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
