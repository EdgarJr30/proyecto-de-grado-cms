import { supabase } from '../lib/supabaseClient';
import { getTodayISODate } from '../utils/formatDate';

const OPEN_STATUSES = ['Pendiente', 'En Ejecución', 'En Validación'];
const LIST_COLUMNS =
  'id,title,status,priority,is_urgent,deadline_date,incident_date,location_name';

export type HomeTicket = {
  id: number;
  title: string;
  status: string | null;
  priority: string | null;
  is_urgent: boolean | null;
  deadline_date: string | null;
  incident_date: string | null;
  location_name: string | null;
};

export type HomeOrders = {
  open: number;
  overdue: number;
  urgent: number;
  next: HomeTicket[];
};

export type HomeRequests = { pending: number; latest: HomeTicket[] };
export type HomeAssets = { total: number; unavailable: number };

function openOrders(columns: string, head = false) {
  return supabase
    .from('v_tickets_compat')
    .select(columns, { count: 'exact', head })
    .eq('is_accepted', true)
    .eq('is_archived', false)
    .in('status', OPEN_STATUSES);
}

export async function getHomeOrders(): Promise<HomeOrders> {
  const [open, overdue, urgent] = await Promise.all([
    openOrders(LIST_COLUMNS)
      .order('is_urgent', { ascending: false })
      .order('deadline_date', { ascending: true, nullsFirst: false })
      .limit(6),
    openOrders('id', true).lt('deadline_date', getTodayISODate()),
    openOrders('id', true).eq('is_urgent', true),
  ]);

  const error = open.error ?? overdue.error ?? urgent.error;
  if (error) throw new Error(error.message);

  return {
    open: open.count ?? 0,
    overdue: overdue.count ?? 0,
    urgent: urgent.count ?? 0,
    next: (open.data ?? []) as unknown as HomeTicket[],
  };
}

export async function getHomeRequests(): Promise<HomeRequests> {
  const { data, count, error } = await supabase
    .from('v_tickets_compat')
    .select(LIST_COLUMNS, { count: 'exact' })
    .eq('is_accepted', false)
    .eq('is_archived', false)
    .order('id', { ascending: false })
    .limit(5);

  if (error) throw new Error(error.message);
  return {
    pending: count ?? 0,
    latest: (data ?? []) as unknown as HomeTicket[],
  };
}

export async function getHomeAssets(): Promise<HomeAssets> {
  const [total, unavailable] = await Promise.all([
    supabase.from('v_assets').select('id', { count: 'exact', head: true }),
    supabase
      .from('v_assets')
      .select('id', { count: 'exact', head: true })
      .in('status', ['FUERA_DE_SERVICIO', 'EN_MANTENIMIENTO']),
  ]);

  const error = total.error ?? unavailable.error;
  if (error) throw new Error(error.message);
  return { total: total.count ?? 0, unavailable: unavailable.count ?? 0 };
}
