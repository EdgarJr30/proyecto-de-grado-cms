import { cn } from '../../utils/cn';

type BrandMarkProps = {
  logoSrc: string | null;
  name: string;
  compact?: boolean;
  onDark?: boolean;
  className?: string;
};

/** Logo de la sociedad; si aún no se ha configurado, ícono y nombre de la app. */
export default function BrandMark({
  logoSrc,
  name,
  compact = false,
  onDark = false,
  className,
}: BrandMarkProps) {
  if (logoSrc) {
    return (
      <img
        src={logoSrc}
        alt={name}
        className={cn(
          'object-contain object-left',
          compact ? 'h-8 w-8' : 'h-8 w-auto max-w-[9.5rem]',
          className
        )}
      />
    );
  }

  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2.5', className)}>
      <img src="/ICONO.svg" alt="" className="h-8 w-8 shrink-0" />
      {compact ? null : (
        <span
          className={cn(
            'truncate text-lg font-bold tracking-tight',
            onDark ? 'text-white' : 'text-slate-900 dark:text-white'
          )}
        >
          {name}
        </span>
      )}
    </span>
  );
}
