// components/dashboard/technicians/AssigneesTable.tsx
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { Assignee, AssigneeSection } from '../../../types/Assignee';
import {
  getAssigneesPaginated,
  createAssignee,
  updateAssignee,
  deleteAssignee,
  setAssigneeActive,
  bulkSetAssigneeActive,
  formatAssigneeFullName,
} from '../../../services/assigneeService';
import {
  getUsersForAssigneeLinking,
  type UserLinkOption,
} from '../../../services/userAdminService';
import { useCan } from '../../../rbac/PermissionsContext';
import {
  showConfirmAlert,
  showToastError,
  showToastSuccess,
} from '../../../notifications';
import AnimatedDialog from '../../ui/AnimatedDialog';

interface Props {
  searchTerm: string;
  sectionFilter: AssigneeSection | 'TODOS';
  includeInactive: boolean;
}

const PAGE_SIZE = 8;

function cx(...classes: Array<string | false | undefined>) {
  return classes.filter(Boolean).join(' ');
}

function SectionChip({ value }: { value: AssigneeSection }) {
  const map: Record<AssigneeSection, string> = {
    'SIN ASIGNAR': 'bg-gray-100 text-gray-800 border-gray-200',
    Internos: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    TERCEROS: 'bg-amber-50 text-amber-700 border-amber-200',
    OTROS: 'bg-slate-100 text-slate-700 border-slate-200',
  };
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium',
        map[value]
      )}
    >
      {value}
    </span>
  );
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

type FormState = {
  id?: number;
  name: string;
  last_name: string;
  section: AssigneeSection;
  email: string;
  phone: string;
  user_id: string;
  is_active: boolean;
};

const EMPTY_FORM: FormState = {
  name: '',
  last_name: '',
  section: 'SIN ASIGNAR',
  email: '',
  phone: '',
  user_id: '',
  is_active: true,
};

export default function AssigneesTable({
  searchTerm,
  sectionFilter,
  includeInactive,
}: Props) {
  const prefersReducedMotion = useReducedMotion();
  const checkbox = useRef<HTMLInputElement>(null);

  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [selectedRows, setSelectedRows] = useState<Assignee[]>([]);
  const [checked, setChecked] = useState(false);
  const [indeterminate, setIndeterminate] = useState(false);

  const [page, setPage] = useState(0);
  const [count, setCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const [detail, setDetail] = useState<Assignee | null>(null);

  const [openForm, setOpenForm] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [platformUsers, setPlatformUsers] = useState<UserLinkOption[]>([]);
  const [loadingPlatformUsers, setLoadingPlatformUsers] = useState(true);
  const isEditing = useMemo(() => typeof form.id === 'number', [form.id]);

  const isSearching = searchTerm.trim().length >= 2;

  const canFull = useCan('assignees:full_access');
  const canCancel = useCan('assignees:cancel');
  const canDelete = useCan('assignees:delete');

  useLayoutEffect(() => {
    const isIndeterminate =
      selectedRows.length > 0 && selectedRows.length < assignees.length;
    setChecked(
      selectedRows.length === assignees.length && assignees.length > 0
    );
    setIndeterminate(isIndeterminate);
    if (checkbox.current) checkbox.current.indeterminate = isIndeterminate;
  }, [selectedRows, assignees.length]);

  function toggleAll() {
    setSelectedRows(checked || indeterminate ? [] : assignees);
    setChecked(!checked && !indeterminate);
    setIndeterminate(false);
  }

  async function reload(resetPage?: boolean) {
    setIsLoading(true);
    try {
      const p = resetPage ? 0 : page;
      const { data, count } = await getAssigneesPaginated({
        page: p,
        pageSize: PAGE_SIZE,
        search: isSearching ? searchTerm : undefined,
        section: sectionFilter,
        includeInactive,
      });
      setAssignees(data);
      setCount(count);
      if (resetPage) setPage(0);
    } catch (e) {
      showToastError(
        e instanceof Error ? e.message : 'Error cargando responsables'
      );
    } finally {
      setIsLoading(false);
    }
  }

  // efectos: filtros, búsqueda y paginación
  useEffect(() => {
    void reload(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionFilter, includeInactive, isSearching, searchTerm]);

  useEffect(() => {
    if (isSearching) return; // cuando hay búsqueda, reset de página ya se hace en el efecto anterior
    void reload(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      setLoadingPlatformUsers(true);
      try {
        const data = await getUsersForAssigneeLinking();
        if (!cancelled) {
          setPlatformUsers(data);
        }
      } catch (e) {
        if (!cancelled) {
          showToastError(
            e instanceof Error
              ? e.message
              : 'Error cargando usuarios de la plataforma'
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingPlatformUsers(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!detail && !openForm) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (openForm) {
        if (submitting) return;
        setOpenForm(false);
        return;
      }
      setDetail(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detail, openForm, submitting]);

  const platformUserOptions = useMemo(() => {
    const options = platformUsers.map((user) => {
      const fullName = [user.name, user.last_name].filter(Boolean).join(' ').trim();
      const baseLabel = fullName || user.email || user.id;
      const suffix = user.email && user.email !== baseLabel ? ` - ${user.email}` : '';
      const inactive = user.is_active ? '' : ' (inactivo)';
      return {
        value: user.id,
        label: `${baseLabel}${suffix}${inactive}`,
      };
    });

    if (
      form.user_id &&
      !options.some((option) => option.value === form.user_id)
    ) {
      options.unshift({
        value: form.user_id,
        label: `${form.user_id} (usuario no disponible)`,
      });
    }

    return options;
  }, [form.user_id, platformUsers]);

  const platformUsersById = useMemo(
    () =>
      platformUsers.reduce<Record<string, string>>((acc, user) => {
        const fullName = [user.name, user.last_name].filter(Boolean).join(' ').trim();
        const baseLabel = fullName || user.email || user.id;
        const suffix = user.email && user.email !== baseLabel ? ` - ${user.email}` : '';
        acc[user.id] = `${baseLabel}${suffix}${user.is_active ? '' : ' (inactivo)'}`;
        return acc;
      }, {}),
    [platformUsers]
  );

  // --- acciones fila ---
  async function handleToggleActive(a: Assignee) {
    if (!canFull) {
      showToastError('No tienes permiso para activar/desactivar técnicos.');
      return;
    }
    if (a.is_active) {
      const ok = await showConfirmAlert({
        title: 'Desactivar responsable',
        text: `¿Seguro que quieres desactivar a "${formatAssigneeFullName(a)}"?`,
        confirmButtonText: 'Sí, desactivar',
      });
      if (!ok) return;
    }

    setIsLoading(true);
    try {
      await setAssigneeActive(a.id, !a.is_active);
      showToastSuccess(
        !a.is_active ? 'Responsable activado.' : 'Responsable desactivado.'
      );
      await reload();
    } catch (e) {
      showToastError(e instanceof Error ? e.message : 'Error cambiando estado');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleDelete(a: Assignee) {
    if (!canDelete) {
      showToastError('No tienes permiso para eliminar técnicos.');
      return;
    }
    const ok = await showConfirmAlert({
      title: 'Eliminar responsable',
      text: `¿Eliminar al responsable "${formatAssigneeFullName(
        a
      )}"? Esta acción no se puede deshacer.`,
      confirmButtonText: 'Sí, eliminar',
    });
    if (!ok) return;
    setIsLoading(true);
    try {
      await deleteAssignee(a.id);
      showToastSuccess('Responsable eliminado.');
      await reload();
    } catch (e) {
      showToastError(
        e instanceof Error ? e.message : 'Error eliminando responsable'
      );
    } finally {
      setIsLoading(false);
    }
  }

  async function handleBulkDeactivate() {
    if (!canFull) {
      showToastError('No tienes permiso para activar/desactivar técnicos.');
      return;
    }
    if (selectedRows.length === 0) return;
    const activeCount = selectedRows.filter((r) => r.is_active).length;
    if (activeCount === 0) {
      showToastSuccess('No hay responsables activos para desactivar.');
      return;
    }
    const ok = await showConfirmAlert({
      title: 'Desactivar selección',
      text: `¿Desactivar ${activeCount} responsable(s) seleccionado(s)?`,
      confirmButtonText: 'Sí, desactivar',
    });
    if (!ok) return;

    const ids = selectedRows.map((r) => r.id);
    setIsLoading(true);
    try {
      await bulkSetAssigneeActive(ids, false);
      showToastSuccess(`Se desactivaron ${activeCount} responsables.`);
      setSelectedRows([]);
      await reload();
    } catch (e) {
      showToastError(
        e instanceof Error ? e.message : 'Error en desactivación masiva'
      );
    } finally {
      setIsLoading(false);
    }
  }

  function openCreate() {
    if (!canFull) {
      showToastError('No tienes permiso para crear/editar técnicos.');
      return;
    }
    setForm(EMPTY_FORM);
    setOpenForm(true);
  }

  function openEdit(a: Assignee) {
    if (!canFull) {
      showToastError('No tienes permiso para crear/editar técnicos.');
      return;
    }
    setForm({
      id: a.id,
      name: a.name,
      last_name: a.last_name,
      section: a.section,
      email: a.email ?? '',
      phone: a.phone ?? '',
      user_id: a.user_id ?? '',
      is_active: a.is_active,
    });
    setOpenForm(true);
  }

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    if (!canFull) {
      showToastError('No tienes permiso para crear/editar técnicos.');
      return;
    }
    if (!form.name.trim() || !form.last_name.trim()) {
      showToastError('Nombre y Apellido son obligatorios.');
      return;
    }
    if (!form.section) {
      showToastError('Selecciona una sección.');
      return;
    }
    setSubmitting(true);
    try {
      if (isEditing) {
        await updateAssignee(form.id!, {
          name: form.name,
          last_name: form.last_name,
          section: form.section,
          email: form.email || null,
          phone: form.phone || null,
          user_id: form.user_id || null,
          is_active: form.is_active,
        });
        showToastSuccess('Responsable actualizado.');
      } else {
        await createAssignee({
          name: form.name,
          last_name: form.last_name,
          section: form.section,
          email: form.email || null,
          phone: form.phone || null,
          user_id: form.user_id || null,
          is_active: form.is_active,
        });
        showToastSuccess('Responsable creado.');
      }
      setOpenForm(false);
      await reload(true);
    } catch (e) {
      showToastError(
        e instanceof Error ? e.message : 'Error guardando responsable'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="people-board flex flex-col flex-1 min-h-0">
      {/* Toolbar superior */}
      <div className="people-table-toolbar flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white/85 px-3 py-2 shadow-sm">
        <div className="text-sm text-gray-700 font-medium">
          <span className="mr-2">Sección:</span>
          <strong>{sectionFilter}</strong>
        </div>

        <span className="rounded-full border border-gray-300 bg-white px-2 py-0.5 text-xs text-gray-600">
          {includeInactive ? 'Incluye inactivos' : 'Solo activos'}
        </span>

        <div className="ml-auto flex items-center gap-3">
          <button
            type="button"
            onClick={openCreate}
            disabled={!canFull}
            title={
              !canFull
                ? 'No tienes permiso para crear/editar técnicos'
                : undefined
            }
            className="inline-flex items-center rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            Nuevo responsable
          </button>

          <button
            type="button"
            onClick={handleBulkDeactivate}
            disabled={selectedRows.length === 0 || isLoading || !canCancel}
            title={
              !canCancel
                ? 'No tienes permiso para activar/desactivar técnicos'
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

      {/* CONTENEDOR SCROLLABLE */}
      <div className="mt-2 flex-1 min-h-0">
        {/* ===== Vista Móvil: tarjetas ===== */}
        <div className="md:hidden space-y-3 overflow-y-auto">
          {isLoading ? (
            <div className="py-8 text-center text-gray-400">Cargando…</div>
          ) : assignees.length === 0 ? (
            <div className="py-8 text-center text-gray-400">
              Sin responsables.
            </div>
          ) : (
            assignees.map((a, index) => {
              const selected = selectedRows.includes(a);
              return (
                <motion.div
                  key={a.id}
                  className={cx(
                    'rounded-xl border border-gray-200 bg-white p-4 shadow-sm',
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
                  onClick={() => setDetail(a)}
                >
                  <div className="flex items-start gap-3">
                    {/* checkbox */}
                    <input
                      type="checkbox"
                      className="mt-1 h-5 w-5 shrink-0 rounded border-gray-300 text-indigo-600 focus:ring-indigo-600"
                      checked={selected}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        if (e.target.checked)
                          setSelectedRows((prev) => [...prev, a]);
                        else
                          setSelectedRows((prev) =>
                            prev.filter((x) => x !== a)
                          );
                      }}
                    />

                    <div className="flex-1 min-w-0">
                      <div className="text-xs text-gray-500">#{a.id}</div>
                      <div className="mt-0.5 text-base font-semibold text-gray-900 line-clamp-1">
                        {formatAssigneeFullName(a)}
                      </div>

                      <div className="mt-2 flex items-center gap-2 text-sm">
                        <SectionChip value={a.section} />
                        <ActiveChip active={a.is_active} />
                      </div>

                      {(a.email || a.phone) && (
                        <div className="mt-3 text-sm text-gray-600">
                          {a.email && <span className="mr-2">{a.email}</span>}
                          {a.phone && <span className="mr-2">• {a.phone}</span>}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Acciones */}
                  <div className="mt-3 flex items-center justify-end gap-4">
                    <button
                      className="text-indigo-600 hover:text-indigo-500 text-sm cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetail(a);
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
                        openEdit(a);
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
                        handleToggleActive(a);
                      }}
                    >
                      {a.is_active ? 'Desactivar' : 'Activar'}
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
                        handleDelete(a);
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
                        disabled={!canFull}
                        title={
                          !canFull
                            ? 'No tienes permiso para seleccionar para desactivar'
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
                      ID
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Nombre
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Sección
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Estado
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Correo
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                      Teléfono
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
                        colSpan={8}
                        className="py-10 text-center text-gray-400"
                      >
                        Cargando…
                      </td>
                    </tr>
                  ) : assignees.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="py-10 text-center text-gray-400"
                      >
                        Sin responsables.
                      </td>
                    </tr>
                  ) : (
                    assignees.map((a, index) => {
                      const selected = selectedRows.includes(a);
                      return (
                        <motion.tr
                          key={a.id}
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
                          onClick={() => setDetail(a)}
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
                              className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-600 cursor-pointer"
                              checked={selected}
                              onChange={(e) => {
                                if (e.target.checked)
                                  setSelectedRows((prev) => [...prev, a]);
                                else
                                  setSelectedRows((prev) =>
                                    prev.filter((x) => x !== a)
                                  );
                              }}
                            />
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100 text-sm font-medium text-gray-900 whitespace-nowrap">
                            #{a.id}
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100">
                            <div className="text-sm font-medium text-gray-900 line-clamp-1">
                              {formatAssigneeFullName(a)}
                            </div>
                            <div className="text-sm text-gray-500 line-clamp-1">
                              {a.user_id
                                ? `Usuario vinculado: ${a.user_id}`
                                : '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100 whitespace-nowrap">
                            <SectionChip value={a.section} />
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100 whitespace-nowrap">
                            <ActiveChip active={a.is_active} />
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100 text-sm text-gray-700 whitespace-nowrap">
                            {a.email ?? '—'}
                          </td>
                          <td className="px-4 py-3 border-b border-gray-100 text-sm text-gray-700 whitespace-nowrap">
                            {a.phone ?? '—'}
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
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEdit(a);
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
                                  handleToggleActive(a);
                                }}
                              >
                                {a.is_active ? 'Desactivar' : 'Activar'}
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
                                  handleDelete(a);
                                }}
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

      {/* Paginación (solo cuando NO hay búsqueda) */}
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
                <h2 className="text-lg font-semibold">
                  Detalle del responsable
                </h2>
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
                    {formatAssigneeFullName(detail)}
                  </div>
                </div>
                <div>
                  <div className="text-gray-500">Sección</div>
                  <div className="text-gray-900">
                    <SectionChip value={detail.section} />
                  </div>
                </div>
                <div>
                  <div className="text-gray-500">Correo</div>
                  <div className="text-gray-900">{detail.email || '—'}</div>
                </div>
                <div>
                  <div className="text-gray-500">Teléfono</div>
                  <div className="text-gray-900">{detail.phone || '—'}</div>
                </div>
                <div>
                  <div className="text-gray-500">Estado</div>
                  <div className="text-gray-900">
                    <ActiveChip active={detail.is_active} />
                  </div>
                </div>
                <div>
                  <div className="text-gray-500">User ID vinculado</div>
                  <div className="text-gray-900">
                    {detail.user_id
                      ? (platformUsersById[detail.user_id] ?? detail.user_id)
                      : '—'}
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

      {/* Modal Crear/Editar */}
      {openForm && (
        <AnimatedDialog
          open
          onClose={() => setOpenForm(false)}
          overlayClassName="bg-black/30"
          panelClassName="w-full max-w-md"
        >
            <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-lg">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">
                  {isEditing ? 'Editar responsable' : 'Nuevo responsable'}
                </h2>
                <button
                  type="button"
                  onClick={() => setOpenForm(false)}
                  className="text-gray-500"
                  aria-label="Cerrar"
                  title="Cerrar"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={submitForm} className="mt-4 space-y-4">
                {/* Nombre */}
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Nombre
                  </label>
                  <input
                    className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={form.name}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, name: e.target.value }))
                    }
                    required
                  />
                </div>

                {/* Apellido */}
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Apellido
                  </label>
                  <input
                    className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={form.last_name}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, last_name: e.target.value }))
                    }
                    required
                  />
                </div>

                {/* Sección */}
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Sección
                  </label>
                  <select
                    className="mt-1 block w-full rounded-md border-gray-300 bg-white shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={form.section}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        section: e.target.value as AssigneeSection,
                      }))
                    }
                    required
                  >
                    {(
                      [
                        'SIN ASIGNAR',
                        'Internos',
                        'TERCEROS',
                        'OTROS',
                      ] as AssigneeSection[]
                    ).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Email */}
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Correo (opcional)
                  </label>
                  <input
                    type="email"
                    className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={form.email}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, email: e.target.value }))
                    }
                  />
                </div>

                {/* Teléfono */}
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Teléfono (opcional)
                  </label>
                  <input
                    className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={form.phone}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, phone: e.target.value }))
                    }
                  />
                </div>

                {/* User ID vinculado */}
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    User ID vinculado (opcional)
                  </label>
                  <select
                    className="mt-1 block w-full rounded-md border-gray-300 bg-white shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
                    value={form.user_id}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, user_id: e.target.value }))
                    }
                    disabled={loadingPlatformUsers}
                  >
                    <option value="">
                      {loadingPlatformUsers
                        ? 'Cargando usuarios...'
                        : 'Sin vincular'}
                    </option>
                    {platformUserOptions.map((user) => (
                      <option key={user.value} value={user.value}>
                        {user.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs text-gray-500">
                    Selecciona un usuario existente para vincularlo a este
                    técnico. Sigue siendo opcional.
                  </p>
                </div>

                {/* Activo */}
                <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    className="h-4 w-4 border-gray-300 rounded text-indigo-600 focus:ring-indigo-600 cursor-pointer"
                    checked={form.is_active}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, is_active: e.target.checked }))
                    }
                  />
                  Activo
                </label>

                {/* Botones */}
                <div className="mt-6 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setOpenForm(false)}
                    className="rounded-md border px-3 py-2 text-sm"
                    disabled={submitting}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
                    disabled={submitting || !canFull}
                    title={
                      !canFull
                        ? 'No tienes permiso para crear/editar técnicos'
                        : undefined
                    }
                  >
                    {submitting
                      ? isEditing
                        ? 'Guardando…'
                        : 'Creando…'
                      : isEditing
                        ? 'Guardar cambios'
                        : 'Crear'}
                  </button>
                </div>
              </form>
            </div>
        </AnimatedDialog>
      )}
    </div>
  );
}
