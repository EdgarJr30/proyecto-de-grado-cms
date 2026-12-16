import { DollarSign, RefreshCw } from 'lucide-react';
import { InventoryFiltersDropdown } from '../../../components/InventoryFiltersDropdown';
import { GhostButton } from './buttons';

type SortKey = 'updated_at' | 'avg_unit_cost' | 'part_code' | 'warehouse_code';
type SortDir = 'asc' | 'desc';

export function PartCostsToolbar({
  isLoading,

  q,
  onChangeQ,



  sortKey,
  sortDir,
  onChangeSortKey,
  onChangeSortDir,

  onReload,
}: {
  isLoading: boolean;

  q: string;
  onChangeQ: (v: string) => void;



  sortKey: SortKey;
  sortDir: SortDir;
  onChangeSortKey: (v: SortKey) => void;
  onChangeSortDir: (v: SortDir) => void;

  onReload: () => void;
}) {
  return (
    <div className="px-4 md:px-6 lg:px-8 py-4">
      <InventoryFiltersDropdown
        icon={DollarSign}
        title="Filtros y orden"
        searchValue={q}
        searchPlaceholder="Código o nombre de repuesto / almacén…"
        onSearchChange={onChangeQ}
        panelActions={
          <GhostButton
            onClick={onReload}
            disabled={isLoading}
            icon={RefreshCw}
            title={isLoading ? 'Cargando…' : undefined}
          >
            Recargar
          </GhostButton>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700">
              Ordenar por
            </label>
            <select
              value={sortKey}
              onChange={(e) => onChangeSortKey(e.target.value as SortKey)}
              className="mt-1 w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-200"
            >
              <option value="updated_at">Última actualización</option>
              <option value="avg_unit_cost">Costo promedio</option>
              <option value="part_code">Código de repuesto</option>
              <option value="warehouse_code">Código de almacén</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700">
              Dirección
            </label>
            <select
              value={sortDir}
              onChange={(e) => onChangeSortDir(e.target.value as SortDir)}
              className="mt-1 w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-200"
            >
              <option value="desc">Descendente</option>
              <option value="asc">Ascendente</option>
            </select>
          </div>
        </div>
      </InventoryFiltersDropdown>
    </div>
  );
}
