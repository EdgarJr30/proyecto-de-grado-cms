import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useAuth } from '../../../context/AuthContext';
import { useUser } from '../../../context/UserContext';
import { useCan } from '../../../rbac/PermissionsContext';
import { supabaseNoPersist } from '../../../lib/supabaseNoPersist';
import {
  getUsersPaginated,
  setUserActive,
  bulkSetUserActive,
  deleteUser,
  type DbUser,
} from '../../../services/userAdminService';
import {
  showConfirmAlert,
  showToastError,
  showToastSuccess,
} from '../../../notifications';
import { formatDateInTimezone } from '../../../utils/formatDate';
import {
  DEFAULT_SECURE_PASSWORD_LENGTH,
  generateSecurePassword,
} from '../../../utils/passwordGenerator';
import { MAX_EMAIL_LENGTH } from '../../../utils/validators';
import UserEditModal from './UserEditModal';
import PasswordInput from '../../ui/password-input';
import AnimatedDialog from '../../ui/AnimatedDialog';

interface Role {
  id: number;
  name: string;
}

interface Props {
  searchTerm: string;
  selectedLocation: string; // viene del filtro (string)
  includeInactive: boolean;
}

const PAGE_SIZE = 8;

function cx(...classes: Array<string | false | undefined>) {
  return classes.filter(Boolean).join(' ');
}

function ActiveChip({ active }: { active: boolean }) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium',
        active
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : 'bg-rose-50 text-rose-700 border-rose-200'
      )}
    >
      {active ? 'Activo' : 'Inactivo'}
    </span>
  );
}

// Helper seguro para extraer mensajes de error
function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const anyErr = err as {
      message?: string;
      error_description?: string;
      error?: string;
      code?: string;
    };
    return (
      anyErr.message ??
      anyErr.error_description ??
      anyErr.error ??
      anyErr.code ??
      'Ocurrió un error'
    );
  }
  return 'Ocurrió un error';
}

type DbLocation = {
  id: number;
  name: string;
  code: string;
  is_active: boolean;
};

export default function UsersTable({
  searchTerm,
  selectedLocation,
  includeInactive,
}: Props) {
  const prefersReducedMotion = useReducedMotion();
  const checkbox = useRef<HTMLInputElement>(null);

  const [roles, setRoles] = useState<Role[]>([]);

  const [rows, setRows] = useState<DbUser[]>([]);
  const [selectedRows, setSelectedRows] = useState<DbUser[]>([]);
  const [checked, setChecked] = useState(false);
  const [indeterminate, setIndeterminate] = useState(false);

  const [page, setPage] = useState(0);
  const [count, setCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const [detail, setDetail] = useState<DbUser | null>(null);

  // === Modal editar (separado) ===
  const [openEditModal, setOpenEditModal] = useState(false);
  const [editingUser, setEditingUser] = useState<DbUser | null>(null);

  // === Crear usuario (modal) ===
  const [openCreate, setOpenCreate] = useState(false);
  const [nameC, setNameC] = useState('');
  const [lastNameC, setLastNameC] = useState('');
  const [emailC, setEmailC] = useState('');
  const [locationIdC, setLocationIdC] = useState<number | ''>('');
  const [passwordC, setPasswordC] = useState('');
  const [rolIdC, setRolIdC] = useState<number | ''>('');
  const [createFormVersion, setCreateFormVersion] = useState(0);
  const [submittingCreate, setSubmittingCreate] = useState(false);
  const [msgCreate, setMsgCreate] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [locations, setLocations] = useState<DbLocation[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(true);

  const isSearching = searchTerm.trim().length >= 2;

  const { refresh: refreshAuth } = useAuth();
  const { refresh: refreshUser } = useUser();

  // Permisos
  const canRead = useCan('users:read');
  const canFull = useCan('users:full_access');
  const canCancel = useCan('users:cancel');
  const canDelete = useCan('users:delete');
  const canManageRoles = useCan('rbac:manage_roles');

  const errors: Partial<Record<'email', string>> = {};

  const locationNameById = useMemo(() => {
    const m = new Map<number, string>();
    for (const l of locations) m.set(l.id, l.name);
    return m;
  }, [locations]);

  const selectedLocationId = useMemo(() => {
    const raw = selectedLocation?.trim() ?? '';
    if (!raw) return null;
    const numeric = toIntOrNull(raw);
    if (numeric != null) return numeric;
    const lower = raw.toLowerCase();
    const byNameOrCode = locations.find(
      (l) =>
        l.name.trim().toLowerCase() === lower ||
        l.code.trim().toLowerCase() === lower
    );
    return byNameOrCode?.id ?? null;
  }, [selectedLocation, locations]);

  useLayoutEffect(() => {
    const isIndet =
      selectedRows.length > 0 && selectedRows.length < rows.length;
    setChecked(selectedRows.length === rows.length && rows.length > 0);
    setIndeterminate(isIndet);
    if (checkbox.current) checkbox.current.indeterminate = isIndet;
  }, [selectedRows, rows.length, rows]);

  useEffect(() => {
    let active = true;

    (async () => {
      setLoadingLocations(true);
      try {
        const { data, error } = await (
          await import('../../../lib/supabaseClient')
        ).supabase
          .from('locations')
          .select('id,name,code,is_active')
          .order('name');

        if (!active) return;

        if (error) {
          showToastError(error.message);
          setLocations([]);
        } else {
          setLocations((data ?? []) as DbLocation[]);
        }
      } catch (err: unknown) {
        if (!active) return;
        showToastError(extractErrorMessage(err));
        setLocations([]);
      } finally {
        if (active) setLoadingLocations(false);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  function toggleAll() {
    setSelectedRows(checked || indeterminate ? [] : rows);
    setChecked(!checked && !indeterminate);
    setIndeterminate(false);
  }

  function toIntOrNull(v: string): number | null {
    const s = v.trim();
    if (!s) return null;
    if (!/^\d+$/.test(s)) return null;
    return Number(s);
  }

  async function reload(resetPage?: boolean) {
    if (!canRead && !canFull) return;
    setIsLoading(true);

    try {
      const p = resetPage ? 0 : page;

      const { data, count: total } = await getUsersPaginated({
        page: p,
        pageSize: PAGE_SIZE,
        search: isSearching ? searchTerm : undefined,
        location_id: selectedLocationId,
        includeInactive,
      });

      setRows(data);
      setCount(total);
      if (resetPage) setPage(0);
    } catch (e: unknown) {
      showToastError(extractErrorMessage(e));
    } finally {
      setIsLoading(false);
    }
  }

  // Cargar roles
  useEffect(() => {
    let active = true;
    (async () => {
      const { data, error } = await (
        await import('../../../lib/supabaseClient')
      ).supabase
        .from('roles')
        .select('id,name')
        .order('name');

      if (!active) return;
      if (error) {
        showToastError(error.message);
      } else {
        setRoles((data ?? []) as Role[]);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // filtros
  useEffect(() => {
    void reload(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeInactive, selectedLocationId, isSearching, searchTerm]);

  // paginación (solo si NO está buscando)
  useEffect(() => {
    if (isSearching) return;
    void reload(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  // --- Editar ---
  function openEdit(u: DbUser) {
    if (!canFull) {
      showToastError('No tienes permiso para editar usuarios.');
      return;
    }
    setEditingUser(u);
    setOpenEditModal(true);
  }

  // SweetAlert2 de confirmación
  const confirmDialog = async (opts: {
    title: string;
    text: string;
    confirmText?: string;
  }) => {
    const { title, text, confirmText = 'Sí, continuar' } = opts;
    return showConfirmAlert({
      title,
      text,
      confirmButtonText: confirmText,
    });
  };

  async function handleToggleActive(u: DbUser) {
    if (!canCancel) {
      showToastError('No tienes permiso para activar/desactivar usuarios.');
      return;
    }

    const willDeactivate = u.is_active === true;
    if (willDeactivate) {
      const ok = await confirmDialog({
        title: 'Desactivar usuario',
        text: `¿Seguro que quieres desactivar a "${u.email}"? No podrá iniciar sesión hasta reactivarlo.`,
        confirmText: 'Sí, desactivar',
      });
      if (!ok) return;
    }

    setIsLoading(true);
    try {
      await setUserActive(u.id, !u.is_active);
      showToastSuccess(
        !u.is_active
          ? `Usuario activado: ${u.email}`
          : `Usuario desactivado: ${u.email}`
      );
      await reload();
    } catch (e: unknown) {
      showToastError(extractErrorMessage(e));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleBulkDeactivate() {
    if (!canCancel) {
      showToastError('No tienes permiso para activar/desactivar usuarios.');
      return;
    }
    if (!selectedRows.length) return;

    const ok = await confirmDialog({
      title: 'Desactivar selección',
      text: `¿Desactivar ${selectedRows.length} usuario(s) seleccionado(s)?`,
      confirmText: 'Sí, desactivar',
    });
    if (!ok) return;

    setIsLoading(true);
    try {
      await bulkSetUserActive(
        selectedRows.map((r) => r.id),
        false
      );
      showToastSuccess(`Se desactivaron ${selectedRows.length} usuarios.`);
      setSelectedRows([]);
      await reload();
    } catch (e: unknown) {
      showToastError(extractErrorMessage(e));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleDelete(u: DbUser) {
    if (!canDelete) {
      showToastError('No tienes permiso para eliminar usuarios.');
      return;
    }

    const ok = await confirmDialog({
      title: 'Eliminar usuario',
      text: `¿Eliminar al usuario "${u.email}"? Esta acción no se puede deshacer.`,
      confirmText: 'Sí, eliminar',
    });
    if (!ok) return;

    setIsLoading(true);
    try {
      await deleteUser(u.id);
      showToastSuccess(`Usuario eliminado: ${u.email}`);
      await reload();
    } catch (e: unknown) {
      showToastError(extractErrorMessage(e));
    } finally {
      setIsLoading(false);
    }
  }

  // Crear (con signUp + RPC)
  const resetCreate = () => {
    setNameC('');
    setLastNameC('');
    setEmailC('');
    setLocationIdC('');
    setPasswordC('');
    setRolIdC('');
    setMsgCreate(null);
  };

  const closeCreate = () => {
    setOpenCreate(false);
    resetCreate();
  };

  useEffect(() => {
    if (!detail && !openCreate) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (openCreate) {
        if (submittingCreate) return;
        setOpenCreate(false);
        setNameC('');
        setLastNameC('');
        setEmailC('');
        setLocationIdC('');
        setPasswordC('');
        setRolIdC('');
        setMsgCreate(null);
        return;
      }
      setDetail(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detail, openCreate, submittingCreate]);

  const openCreateModal = () => {
    resetCreate();
    setCreateFormVersion((prev) => prev + 1);
    setOpenCreate(true);
  };

  const handleGeneratePassword = () => {
    try {
      setPasswordC(generateSecurePassword());
      setMsgCreate(null);
    } catch {
      showToastError('No se pudo generar una contraseña segura.');
    }
  };

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setMsgCreate(null);

    if (!nameC || !lastNameC || !emailC || !passwordC) {
      setMsgCreate({
        type: 'err',
        text: 'Completa nombre, apellido, email y password.',
      });
      return;
    }
    if (canManageRoles && !rolIdC) {
      setMsgCreate({ type: 'err', text: 'Selecciona un rol.' });
      return;
    }

    setSubmittingCreate(true);
    sessionStorage.setItem('admin:create-user:guard', '1');

    try {
      const { data: signUpRes, error: signUpErr } =
        await supabaseNoPersist.auth.signUp({
          email: emailC.trim(),
          password: passwordC,
          options: {
            data: {
              name: nameC.trim(),
              last_name: lastNameC.trim(),
              location_id: typeof locationIdC === 'number' ? locationIdC : null,
            },
          },
        });

      if (signUpErr) throw signUpErr;

      const newId = signUpRes.user?.id;
      if (!newId) {
        throw new Error('No se obtuvo el ID del usuario creado en Auth.');
      }

      const locationId = typeof locationIdC === 'number' ? locationIdC : null;

      const payload = {
        p_id: newId,
        p_email: emailC.trim(),
        p_name: nameC.trim(),
        p_last_name: lastNameC.trim(),
        p_location: locationId,
        p_rol_id: canManageRoles ? Number(rolIdC) : null,
      };

      const { error: rpcErr } = await (
        await import('../../../lib/supabaseClient')
      ).supabase.rpc('create_user_in_public', payload);

      if (rpcErr) throw rpcErr;

      await Promise.all([
        refreshAuth({ silent: true }),
        refreshUser({ silent: true }),
      ]);

      showToastSuccess(`Usuario creado: ${emailC.trim()}`);

      setMsgCreate({ type: 'ok', text: 'Usuario creado correctamente.' });
      await reload(true);

      setTimeout(closeCreate, 700);
    } catch (err: unknown) {
      const msg = extractErrorMessage(err);
      setMsgCreate({ type: 'err', text: msg });
      showToastError(msg);
    } finally {
      setSubmittingCreate(false);
    }
  }

  const renderLocation = (u: DbUser) => {
    if (typeof u.location_id === 'number') {
      return locationNameById.get(u.location_id) ?? 'Sin ubicación';
    }
    return '—';
  };

  const selectedLocationLabel =
    selectedLocationId == null
      ? 'TODAS'
      : (locationNameById.get(selectedLocationId) ?? 'Sin ubicación');

  return (
    <div className="people-board flex flex-col flex-1 min-h-0">
      {/* Toolbar superior */}
      <div className="people-table-toolbar flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white/85 px-3 py-2 shadow-sm">
        <div className="text-sm text-gray-700 font-medium">
          <span className="mr-2">Ubicación:</span>
          <strong>{selectedLocationLabel}</strong>
        </div>

        <span className="rounded-full border border-gray-300 bg-white px-2 py-0.5 text-xs text-gray-600">
          {includeInactive ? 'Incluye inactivos' : 'Solo activos'}
        </span>

        <div className="ml-auto flex items-center gap-3">
          <button
            type="button"
            onClick={openCreateModal}
            disabled={!canFull}
            title={
              !canFull
                ? 'No tienes permiso para crear/editar usuarios'
                : !canManageRoles
                  ? 'No tienes permiso para asignar rol (rbac:manage_roles)'
                  : undefined
            }
            className="inline-flex items-center rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            Nuevo usuario
          </button>

          <button
            type="button"
            onClick={() => void handleBulkDeactivate()}
            disabled={selectedRows.length === 0 || isLoading || !canCancel}
            title={
              !canCancel
                ? 'No tienes permiso para activar/desactivar'
                : undefined
            }
            className="inline-flex items-center rounded-xl bg-rose-500 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-rose-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            Desactivar selección
          </button>
        </div>
      </div>

      {/* Meta de paginación */}
      <div className="mt-2 text-sm text-gray-700">
        {isSearching ? (
          <span>
            Resultados filtrados por “{searchTerm}” — {count} encontrado(s)
          </span>
        ) : (
          <span>
            Página {page + 1} de {Math.max(1, Math.ceil(count / PAGE_SIZE))} —{' '}
            {count} total
          </span>
        )}
      </div>

      {/* Lista / Tabla */}
      <div className="mt-2 flex-1 min-h-0">
        {/* ===== Vista Móvil: tarjetas ===== */}
        <div className="md:hidden space-y-3 overflow-y-auto">
          {isLoading ? (
            <div className="py-8 text-center text-gray-400">Cargando…</div>
          ) : rows.length === 0 ? (
            <div className="py-8 text-center text-gray-400">Sin usuarios.</div>
          ) : (
            rows.map((u, index) => {
              const selected = selectedRows.includes(u);
              const roleName =
                roles.find((r) => r.id === u.rol_id)?.name ?? '—';

              return (
                <motion.div
                  key={u.id}
                  className={cx(
                    'rounded-xl border border-gray-200 bg-white p-4 shadow-sm cursor-pointer',
                    selected && 'ring-1 ring-indigo-300'
                  )}
                  initial={
                    prefersReducedMotion
                      ? false
                      : { opacity: 0, y: 12, scale: 0.996 }
                  }
                  animate={
                    prefersReducedMotion ? undefined : { opacity: 1, y: 0, scale: 1 }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : {
                          duration: 0.33,
                          ease: [0.2, 0.8, 0.2, 1],
                          delay: 0.08 + index * 0.03,
                        }
                  }
                  onClick={() => setDetail(u)}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1 h-5 w-5 shrink-0 rounded border-gray-300 text-indigo-600 focus:ring-indigo-600"
                      checked={selected}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        if (!canCancel) return;
                        if (e.target.checked)
                          setSelectedRows((prev) => [...prev, u]);
                        else
                          setSelectedRows((prev) =>
                            prev.filter((x) => x !== u)
                          );
                      }}
                      disabled={!canCancel}
                      title={
                        !canCancel
                          ? 'No tienes permiso para seleccionar'
                          : undefined
                      }
                    />

                    <div className="flex-1 min-w-0">
                      <div className="text-base font-semibold text-gray-900 line-clamp-1">
                        {`${u.name ?? ''} ${u.last_name ?? ''}`.trim() || '—'}
                      </div>

                      <div className="mt-0.5 text-sm text-gray-600 line-clamp-1">
                        {u.email}
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                        <span className="text-slate-600">
                          <span className="text-slate-400">Rol:</span>{' '}
                          {roleName}
                        </span>
                        <ActiveChip active={u.is_active} />
                      </div>

                      <div className="mt-3 text-xs text-gray-500 flex flex-wrap gap-x-4 gap-y-1">
                        <span>
                          <span className="text-gray-400">Ubicación:</span>{' '}
                          {renderLocation(u)}
                        </span>
                        <span>
                          <span className="text-gray-400">Creado:</span>{' '}
                          {formatDateInTimezone(
                            u.created_at,
                            'America/Santo_Domingo',
                            'display'
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Acciones */}
                  <div className="mt-3 flex items-center justify-end gap-4">
                    <button
                      className="text-indigo-600 hover:text-indigo-500 text-sm cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetail(u);
                      }}
                    >
                      Ver
                    </button>

                    <button
                      className="text-emerald-600 hover:text-emerald-500 text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      disabled={!canFull}
                      title={
                        !canFull ? 'No tienes permiso para editar' : undefined
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        openEdit(u);
                      }}
                    >
                      Editar
                    </button>

                    <button
                      className="text-gray-700 hover:text-gray-900 text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      disabled={!canCancel}
                      title={
                        !canCancel
                          ? 'No tienes permiso para activar/desactivar'
                          : undefined
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggleActive(u);
                      }}
                    >
                      {u.is_active ? 'Desactivar' : 'Activar'}
                    </button>

                    <button
                      className="text-rose-600 hover:text-rose-500 text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      disabled={!canDelete}
                      title={
                        !canDelete
                          ? 'No tienes permiso para eliminar'
                          : undefined
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDelete(u);
                      }}
                    >
                      Eliminar
                    </button>
                  </div>
                </motion.div>
              );
            })
          )}
        </div>

        {/* ===== Vista md+: tabla sticky ===== */}
        <div className="hidden md:block h-full min-h-0 overflow-auto">
          <div className="inline-block min-w-full align-middle">
            <div className="people-table-shell overflow-auto rounded-2xl ring-1 ring-gray-200 bg-white shadow-sm">
              <table className="people-table min-w-full border-separate border-spacing-0">
                <thead className="people-table-head bg-white sticky top-0 z-10">
                  <tr>
                    <th className="px-6 w-12">
                      <input
                        ref={checkbox}
                        type="checkbox"
                        disabled={!canCancel}
                        title={
                          !canCancel
                            ? 'No tienes permiso para seleccionar'
                            : undefined
                        }
                        className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-600 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        checked={checked}
                        onChange={(e) => {
                          e.stopPropagation();
                          toggleAll();
                        }}
                      />
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Nombre
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Apellido
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Correo
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Ubicación
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Rol
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Estado
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Creado
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Acciones
                    </th>
                  </tr>
                </thead>

                <tbody className="bg-white">
                  {isLoading ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="py-10 text-center text-gray-400"
                      >
                        Cargando…
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={9}
                        className="py-10 text-center text-gray-400"
                      >
                        Sin usuarios.
                      </td>
                    </tr>
                  ) : (
                    rows.map((u, index) => {
                      const selected = selectedRows.includes(u);
                      const roleName =
                        roles.find((r) => r.id === u.rol_id)?.name ?? '—';

                      return (
                        <motion.tr
                          key={u.id}
                          className={cx(
                            'people-table-row hover:bg-indigo-50/40 transition cursor-pointer',
                            selected && 'bg-indigo-50/70'
                          )}
                          initial={
                            prefersReducedMotion
                              ? false
                              : { opacity: 0, y: 10, scale: 0.997 }
                          }
                          animate={
                            prefersReducedMotion
                              ? undefined
                              : { opacity: 1, y: 0, scale: 1 }
                          }
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : {
                                  duration: 0.3,
                                  ease: [0.2, 0.8, 0.2, 1],
                                  delay: 0.07 + index * 0.024,
                                }
                          }
                          onClick={() => setDetail(u)}
                        >
                          <td
                            className="relative px-6 w-12 border-b border-gray-100"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {selected && (
                              <div className="absolute inset-y-0 left-0 w-0.5 bg-indigo-600" />
                            )}
                            <input
                              type="checkbox"
                              className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-600 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              checked={selected}
                              onChange={(e) => {
                                if (!canCancel) return;
                                if (e.target.checked)
                                  setSelectedRows((prev) => [...prev, u]);
                                else
                                  setSelectedRows((prev) =>
                                    prev.filter((x) => x !== u)
                                  );
                              }}
                              disabled={!canCancel}
                            />
                          </td>

                          <td className="px-4 py-3 border-b border-gray-100 text-sm text-gray-900 whitespace-nowrap">
                            {u.name ?? '—'}
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100 text-sm text-gray-900 whitespace-nowrap">
                            {u.last_name ?? '—'}
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100 text-sm text-gray-700 whitespace-nowrap">
                            {u.email}
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100 text-sm text-gray-700 whitespace-nowrap">
                            {renderLocation(u)}
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100 text-sm text-gray-700 whitespace-nowrap">
                            {roleName}
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100 whitespace-nowrap">
                            <ActiveChip active={u.is_active} />
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100 text-sm text-gray-500 whitespace-nowrap">
                            {formatDateInTimezone(
                              u.created_at,
                              'America/Santo_Domingo',
                              'display'
                            )}
                          </td>

                          <td
                            className="px-4 py-3 border-b border-gray-100 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-3">
                              <button
                                className="text-emerald-600 hover:text-emerald-500 text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                disabled={!canFull}
                                title={
                                  !canFull
                                    ? 'No tienes permiso para editar'
                                    : undefined
                                }
                                onClick={() => openEdit(u)}
                              >
                                Editar
                              </button>

                              <button
                                className="text-gray-700 hover:text-gray-900 text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                disabled={!canCancel}
                                title={
                                  !canCancel
                                    ? 'No tienes permiso para activar/desactivar'
                                    : undefined
                                }
                                onClick={() => void handleToggleActive(u)}
                              >
                                {u.is_active ? 'Desactivar' : 'Activar'}
                              </button>

                              <button
                                className="text-rose-600 hover:text-rose-500 text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                disabled={!canDelete}
                                title={
                                  !canDelete
                                    ? 'No tienes permiso para eliminar'
                                    : undefined
                                }
                                onClick={() => void handleDelete(u)}
                              >
                                Eliminar
                              </button>
                            </div>
                          </td>
                        </motion.tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Paginación */}
      {!isSearching && count > PAGE_SIZE && (
        <div className="people-pagination mt-3 flex justify-end gap-2">
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 text-sm font-medium disabled:opacity-40 cursor-pointer hover:bg-gray-100 disabled:hover:bg-white"
          >
            Anterior
          </button>
          <button
            onClick={() =>
              setPage((p) => (p + 1 < Math.ceil(count / PAGE_SIZE) ? p + 1 : p))
            }
            disabled={page + 1 >= Math.ceil(count / PAGE_SIZE)}
            className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 text-sm font-medium disabled:opacity-40 cursor-pointer hover:bg-gray-100 disabled:hover:bg-white"
          >
            Siguiente
          </button>
        </div>
      )}

      {/* Modal Detalle simple */}
      {detail && (
        <AnimatedDialog
          open
          onClose={() => setDetail(null)}
          overlayClassName="bg-black/30"
          panelClassName="w-full max-w-xl"
        >
            <div className="w-full max-w-xl rounded-xl bg-white p-6 shadow-lg">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">Detalle del usuario</h2>
                <button
                  type="button"
                  onClick={() => setDetail(null)}
                  className="text-gray-500"
                  aria-label="Cerrar"
                  title="Cerrar"
                >
                  ✕
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <div className="text-gray-500">Nombre</div>
                  <div className="text-gray-900 font-medium">
                    {detail.name ?? '—'}
                  </div>
                </div>
                <div>
                  <div className="text-gray-500">Apellido</div>
                  <div className="text-gray-900">{detail.last_name ?? '—'}</div>
                </div>
                <div>
                  <div className="text-gray-500">Correo</div>
                  <div className="text-gray-900">{detail.email}</div>
                </div>
                <div>
                  <div className="text-gray-500">Ubicación</div>
                  <div className="text-gray-900">{renderLocation(detail)}</div>
                </div>
                <div>
                  <div className="text-gray-500">Estado</div>
                  <div className="text-gray-900">
                    <ActiveChip active={detail.is_active} />
                  </div>
                </div>
                <div>
                  <div className="text-gray-500">Creado</div>
                  <div className="text-gray-900">
                    {formatDateInTimezone(
                      detail.created_at,
                      'America/Santo_Domingo',
                      'display'
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-6 flex justify-end gap-2">
                <button
                  className="rounded-md border px-3 py-2 text-sm"
                  onClick={() => setDetail(null)}
                >
                  Cerrar
                </button>
                <button
                  className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed"
                  disabled={!canFull}
                  title={!canFull ? 'No tienes permiso para editar' : undefined}
                  onClick={() => {
                    if (!canFull) return;
                    openEdit(detail);
                    setDetail(null);
                  }}
                >
                  Editar
                </button>
              </div>
            </div>
        </AnimatedDialog>
      )}

      {/* Modal Crear usuario */}
      {openCreate && (
        <AnimatedDialog
          open
          onClose={closeCreate}
          overlayClassName="bg-black/30"
          panelClassName="w-full max-w-md"
        >
            <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-lg">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">Crear usuario</h2>
                <button
                  type="button"
                  onClick={closeCreate}
                  className="text-gray-500"
                  aria-label="Cerrar"
                  title="Cerrar"
                >
                  ✕
                </button>
              </div>

              <p className="mt-1 text-sm text-gray-500">
                Se creará en Auth y en public.users
              </p>

              <form
                key={createFormVersion}
                onSubmit={handleCreateUser}
                className="mt-4 space-y-4"
                autoComplete="off"
              >
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Nombre
                  </label>
                  <input
                    name="create-user-name"
                    autoComplete="off"
                    className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={nameC}
                    onChange={(e) => setNameC(e.target.value)}
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Apellido
                  </label>
                  <input
                    name="create-user-last-name"
                    autoComplete="off"
                    className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={lastNameC}
                    onChange={(e) => setLastNameC(e.target.value)}
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Correo
                  </label>
                  <input
                    type="email"
                    name="create-user-email"
                    autoComplete="off"
                    maxLength={MAX_EMAIL_LENGTH}
                    placeholder="tuemail@cilm.do"
                    className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={emailC}
                    onChange={(e) => setEmailC(e.target.value)}
                    required
                  />
                  <div className="flex justify-between items-center">
                    {errors.email && (
                      <p className="text-sm text-red-500">{errors.email}</p>
                    )}
                    <p
                      className={cx(
                        'text-xs ml-auto',
                        emailC.length >= Math.floor(MAX_EMAIL_LENGTH * 0.85)
                          ? 'text-red-500'
                          : 'text-gray-400'
                      )}
                    >
                      {emailC.length}/{MAX_EMAIL_LENGTH} caracteres
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Ubicación{' '}
                    <span className="text-xs text-gray-400">(opcional)</span>
                  </label>
                  <select
                    className="mt-1 block w-full rounded-md border-gray-300 bg-white shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={locationIdC}
                    onChange={(e) =>
                      setLocationIdC(
                        e.target.value ? Number(e.target.value) : ''
                      )
                    }
                    disabled={loadingLocations}
                  >
                    <option value="">
                      {loadingLocations
                        ? 'Cargando ubicaciones…'
                        : 'Sin ubicación'}
                    </option>
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Password
                  </label>
                  <PasswordInput
                    name="create-user-password"
                    autoComplete="new-password"
                    minLength={8}
                    className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={passwordC}
                    onChange={(e) => setPasswordC(e.target.value)}
                    required
                  />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="text-xs text-gray-500">
                      Sugerida: {DEFAULT_SECURE_PASSWORD_LENGTH} caracteres,
                      mayúsculas, minúsculas, números y símbolos.
                    </p>
                    <button
                      type="button"
                      onClick={handleGeneratePassword}
                      disabled={submittingCreate}
                      className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                    >
                      {passwordC ? 'Regenerar' : 'Generar segura'}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Rol
                  </label>
                  <select
                    className="mt-1 block w-full rounded-md border-gray-300 bg-white shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={rolIdC}
                    onChange={(e) =>
                      setRolIdC(e.target.value ? Number(e.target.value) : '')
                    }
                    required={canManageRoles}
                    disabled={!canManageRoles}
                    title={
                      !canManageRoles
                        ? 'No tienes permiso para asignar rol'
                        : undefined
                    }
                  >
                    <option value="">Selecciona un rol…</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                {msgCreate && (
                  <p
                    className={cx(
                      'text-sm',
                      msgCreate.type === 'ok'
                        ? 'text-green-600'
                        : 'text-red-600'
                    )}
                  >
                    {msgCreate.text}
                  </p>
                )}

                <div className="mt-6 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={closeCreate}
                    className="rounded-md border px-3 py-2 text-sm"
                    disabled={submittingCreate}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
                    disabled={submittingCreate}
                  >
                    {submittingCreate ? 'Creando…' : 'Crear usuario'}
                  </button>
                </div>
              </form>
            </div>
        </AnimatedDialog>
      )}

      {/* Modal Editar usuario (separado) */}
      <UserEditModal
        open={openEditModal}
        user={editingUser}
        onClose={() => {
          setOpenEditModal(false);
          setEditingUser(null);
        }}
        onSaved={async () => {
          await Promise.all([reload(false), refreshUser({ silent: true })]);
        }}
        roles={roles}
        locations={locations}
        loadingLocations={loadingLocations}
        canFull={canFull}
        canManageRoles={canManageRoles}
      />
    </div>
  );
}
