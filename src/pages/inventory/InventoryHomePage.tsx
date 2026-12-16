import { Link } from 'react-router-dom';
import {
  ChevronRight,
  ClipboardCheck,
  DollarSign,
  FileText,
  Layers,
  ListOrdered,
  MapPinned,
  Package,
  PackageSearch,
  Repeat,
  Ruler,
  Tags,
  Truck,
  Warehouse,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { usePermissions } from '../../rbac/PermissionsContext';

type InventoryNavItem = {
  title: string;
  description: string;
  to: string;
  icon: LucideIcon;
  perm?: string[];
};

const SECTIONS: Array<{ title: string; items: InventoryNavItem[] }> = [
  {
    title: 'Catálogo',
    items: [
      {
        title: 'Activos',
        description: 'Equipos del edificio, su estado y mantenimiento preventivo.',
        to: '/inventory/assets',
        icon: Package,
        perm: ['assets:read', 'assets:full_access'],
      },
      {
        title: 'Repuestos',
        description: 'Catálogo con unidad, categoría, estado y criticidad.',
        to: '/inventory/parts',
        icon: PackageSearch,
      },
      {
        title: 'Herramientas',
        description: 'Ubicación, estado, calibración y reservas.',
        to: '/inventory/tools',
        icon: Wrench,
      },
      {
        title: 'Proveedores',
        description: 'Contactos, tiempos de entrega, mínimos y precios.',
        to: '/inventory/vendors',
        icon: Truck,
      },
    ],
  },
  {
    title: 'Existencias y movimientos',
    items: [
      {
        title: 'Disponibilidad',
        description: 'Lo que hay en existencia frente a lo reservado.',
        to: '/inventory/availability',
        icon: Layers,
      },
      {
        title: 'Existencias por ubicación',
        description: 'Detalle por almacén, pasillo y estante.',
        to: '/inventory/stock-by-location',
        icon: MapPinned,
      },
      {
        title: 'Documentos de inventario',
        description: 'Entradas, salidas, transferencias, ajustes y devoluciones.',
        to: '/inventory/docs',
        icon: FileText,
      },
      {
        title: 'Movimientos',
        description: 'Historial por fecha y documento.',
        to: '/inventory/kardex',
        icon: ListOrdered,
      },
      {
        title: 'Reservas por orden',
        description: 'Repuestos y herramientas apartados para órdenes de trabajo.',
        to: '/inventory/reservations',
        icon: ClipboardCheck,
      },
      {
        title: 'Reposición',
        description: 'Mínimos por repuesto y sugerencias de compra.',
        to: '/inventory/reorder',
        icon: Repeat,
      },
      {
        title: 'Costos',
        description: 'Costo de consumo y de reposición.',
        to: '/inventory/costos',
        icon: DollarSign,
      },
    ],
  },
  {
    title: 'Configuración del inventario',
    items: [
      {
        title: 'Almacenes y ubicaciones',
        description: 'Almacenes, pasillos y estantes.',
        to: '/inventory/warehouses',
        icon: Warehouse,
      },
      {
        title: 'Categorías de repuestos',
        description: 'Grupos y subgrupos para clasificar repuestos.',
        to: '/inventory/part-categories',
        icon: Tags,
      },
      {
        title: 'Unidades de medida',
        description: 'Unidades usadas en consumo, compras e inventario.',
        to: '/inventory/uoms',
        icon: Ruler,
      },
    ],
  },
];

export default function InventoryHomePage() {
  const { has } = usePermissions();

  const sections = SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => has(item.perm ?? 'inventory:read')),
  })).filter((section) => section.items.length > 0);

  return (
    <div className="h-screen flex bg-[var(--app-bg)] text-slate-900">
      <main className="flex h-[100dvh] min-w-0 flex-1 flex-col overflow-hidden">
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="mx-auto max-w-7xl space-y-8 px-4 py-6 md:px-6 lg:px-8">
            {!has('inventory:read') || sections.length === 0 ? (
              <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
                No tienes permisos para acceder al módulo de inventario.
              </p>
            ) : (
              sections.map((section) => (
                <section key={section.title}>
                  <h2 className="text-base font-bold text-slate-900">
                    {section.title}
                  </h2>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {section.items.map(({ title, description, to, icon: Icon }) => (
                      <Link
                        key={to}
                        to={to}
                        className="group flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-blue-300 hover:shadow-md"
                      >
                        <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                          <Icon className="h-5 w-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-bold text-slate-900">
                            {title}
                          </span>
                          <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                            {description}
                          </span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-blue-700" />
                      </Link>
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
