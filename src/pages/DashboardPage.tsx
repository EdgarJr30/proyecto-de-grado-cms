import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarX2,
  ClipboardList,
  Inbox,
  MapPin,
  Package,
  Plus,
  type LucideIcon,
} from 'lucide-react';
import Sidebar from '../components/layout/Sidebar';
import { useUser } from '../context/UserContext';
import { useCan } from '../rbac/PermissionsContext';
import { onDataInvalidated } from '../lib/dataInvalidation';
import { getTodayISODate, formatDay } from '../utils/formatDate';
import { cn } from '../utils/cn';
import {
  getHomeAssets,
  getHomeOrders,
  getHomeRequests,
  type HomeAssets,
  type HomeOrders,
  type HomeRequests,
  type HomeTicket,
} from '../services/homeSummaryService';

type Loadable<T> = { data: T | null; failed: boolean };

/** Carga un bloque del inicio por separado: si uno falla, los demás se muestran. */
function useBlock<T>(enabled: boolean, load: () => Promise<T>): Loadable<T> {
  const [state, setState] = useState<Loadable<T>>({ data: null, failed: false });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const run = () => {
      load()
        .then((data) => {
          if (!cancelled) setState({ data, failed: false });
        })
        .catch(() => {
          if (!cancelled) setState((prev) => ({ ...prev, failed: true }));
        });
    };

    run();
    const unsubscribe = onDataInvalidated('tickets', run);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [enabled, load]);

  return state;
}

const TONES = {
  blue: 'bg-blue-50 text-blue-700',
  rose: 'bg-rose-50 text-rose-700',
  amber: 'bg-amber-50 text-amber-700',
  emerald: 'bg-emerald-50 text-emerald-700',
} as const;

function StatCard({
  to,
  icon: Icon,
  label,
  value,
  hint,
  tone,
  failed,
}: {
  to: string;
  icon: LucideIcon;
  label: string;
  value: number | undefined;
  hint?: string;
  tone: keyof typeof TONES;
  failed: boolean;
}) {
  return (
    <Link
      to={to}
      className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-blue-300 hover:shadow-md sm:p-5"
    >
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-600">{label}</p>
        <p className="mt-2 text-3xl font-bold leading-none tabular-nums text-slate-900">
          {value ?? (failed ? '—' : '…')}
        </p>
        <p className="mt-2 text-xs text-slate-500">
          {failed && value === undefined ? 'No se pudo cargar' : hint}
        </p>
      </div>
      <span
        className={cn(
          'hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:inline-flex',
          TONES[tone]
        )}
      >
        <Icon className="h-5 w-5" />
      </span>
    </Link>
  );
}

function Panel({
  title,
  to,
  linkLabel,
  children,
}: {
  title: string;
  to: string;
  linkLabel: string;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <h2 className="text-base font-bold text-slate-900">{title}</h2>
        <Link
          to={to}
          className="shrink-0 text-sm font-semibold text-blue-700 hover:underline"
        >
          {linkLabel}
        </Link>
      </div>
      {children}
    </section>
  );
}

function TicketRows({
  state,
  rows,
  empty,
  dateOf,
}: {
  state: Loadable<unknown>;
  rows: HomeTicket[] | undefined;
  empty: string;
  dateOf: 'deadline_date' | 'incident_date';
}) {
  const today = getTodayISODate();

  if (!rows || rows.length === 0) {
    return (
      <p className="px-5 py-10 text-center text-sm text-slate-500">
        {rows
          ? empty
          : state.failed
            ? 'No se pudo cargar esta lista.'
            : 'Cargando…'}
      </p>
    );
  }

  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((row) => {
        const date = row[dateOf];
        const overdue = dateOf === 'deadline_date' && !!date && date < today;

        return (
          <li key={row.id}>
            <Link
              to={`/tickets/${row.id}`}
              className="flex items-start justify-between gap-4 px-5 py-3.5 hover:bg-slate-50"
            >
              <div className="min-w-0">
                <p className="line-clamp-2 text-sm font-semibold text-slate-900">
                  {row.title}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                  <span>#{row.id}</span>
                  {row.status ? <span>{row.status}</span> : null}
                  {row.location_name ? (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3" />
                      {row.location_name}
                    </span>
                  ) : null}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1.5 text-xs">
                {date ? (
                  <span
                    className={
                      overdue ? 'font-semibold text-rose-700' : 'text-slate-500'
                    }
                  >
                    {overdue ? 'Venció el ' : dateOf === 'deadline_date' ? 'Vence el ' : ''}
                    {formatDay(date)}
                  </span>
                ) : null}
                {row.is_urgent ? (
                  <span className="rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                    Urgente
                  </span>
                ) : null}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function DashboardPage() {
  const { profile } = useUser();
  const canOrders = useCan([
    'work_orders:read',
    'work_orders:read_own',
    'work_orders:full_access',
  ]);
  const canRequests = useCan(['work_requests:read', 'work_requests:full_access']);
  const canAssets = useCan(['assets:read', 'assets:full_access']);
  const canCreate = useCan('work_orders:create');

  const orders = useBlock<HomeOrders>(canOrders, getHomeOrders);
  const requests = useBlock<HomeRequests>(canRequests, getHomeRequests);
  const assets = useBlock<HomeAssets>(canAssets, getHomeAssets);

  const today = useMemo(() => {
    const text = new Intl.DateTimeFormat('es-DO', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
    return text.charAt(0).toUpperCase() + text.slice(1);
  }, []);

  const firstName = profile?.name?.trim().split(/\s+/)[0];

  return (
    <div className="h-screen flex bg-[var(--app-bg)]">
      <Sidebar />

      <main className="flex h-[100dvh] min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex-1 overflow-auto">
          <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-6 lg:px-8">
            <header className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                  {firstName ? `Hola, ${firstName}` : 'Hola'}
                </h1>
                <p className="mt-1 text-sm text-slate-500">{today}</p>
              </div>
              {canCreate ? (
                <Link
                  to="/crear-ticket"
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-blue-500"
                >
                  <Plus className="h-4 w-4" />
                  Crear ticket
                </Link>
              ) : null}
            </header>

            {canOrders || canRequests || canAssets ? (
              <section
                aria-label="Resumen"
                className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-[repeat(auto-fit,minmax(0,1fr))]"
              >
                {canOrders ? (
                  <>
                    <StatCard
                      to="/ordenes_trabajo"
                      icon={ClipboardList}
                      label="Órdenes abiertas"
                      value={orders.data?.open}
                      hint="Sin finalizar"
                      tone="blue"
                      failed={orders.failed}
                    />
                    <StatCard
                      to="/ordenes_trabajo"
                      icon={CalendarX2}
                      label="Vencidas"
                      value={orders.data?.overdue}
                      hint="Pasaron su fecha límite"
                      tone="rose"
                      failed={orders.failed}
                    />
                    <StatCard
                      to="/ordenes_trabajo"
                      icon={AlertTriangle}
                      label="Urgentes"
                      value={orders.data?.urgent}
                      hint="Requieren atención ya"
                      tone="amber"
                      failed={orders.failed}
                    />
                  </>
                ) : null}
                {canRequests ? (
                  <StatCard
                    to="/solicitudes"
                    icon={Inbox}
                    label="Solicitudes"
                    value={requests.data?.pending}
                    hint="Por aprobar"
                    tone="blue"
                    failed={requests.failed}
                  />
                ) : null}
                {canAssets ? (
                  <StatCard
                    to="/inventory/assets"
                    icon={Package}
                    label="Activos"
                    value={assets.data?.total}
                    hint={
                      assets.data
                        ? assets.data.unavailable === 0
                          ? 'Todos disponibles'
                          : `${assets.data.unavailable} no disponibles`
                        : undefined
                    }
                    tone="emerald"
                    failed={assets.failed}
                  />
                ) : null}
              </section>
            ) : (
              <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
                Usa el menú para entrar a tus módulos. Tus tickets están en{' '}
                <Link to="/mi-perfil" className="font-semibold text-blue-700 hover:underline">
                  Mi Perfil
                </Link>
                .
              </p>
            )}

            <div
              className={cn(
                'grid grid-cols-1 items-start gap-4',
                canOrders && canRequests && 'xl:grid-cols-[3fr_2fr]'
              )}
            >
              {canOrders ? (
                <Panel
                  title="Atender primero"
                  to="/ordenes_trabajo"
                  linkLabel="Ver órdenes"
                >
                  <TicketRows
                    state={orders}
                    rows={orders.data?.next}
                    empty="No hay órdenes abiertas."
                    dateOf="deadline_date"
                  />
                </Panel>
              ) : null}
              {canRequests ? (
                <Panel
                  title="Solicitudes por aprobar"
                  to="/solicitudes"
                  linkLabel="Ver solicitudes"
                >
                  <TicketRows
                    state={requests}
                    rows={requests.data?.latest}
                    empty="No hay solicitudes pendientes."
                    dateOf="incident_date"
                  />
                </Panel>
              ) : null}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
