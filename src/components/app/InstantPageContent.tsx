import { useMemo, type ReactNode } from 'react';
import { PresenceContext } from 'framer-motion';

/**
 * El contenido de las páginas se pinta visible desde el primer render: sin esto,
 * cada pantalla nace con opacidad 0 y queda en blanco hasta que corre la animación.
 * Los diálogos y menús con su propio AnimatePresence conservan su transición.
 */
export default function InstantPageContent({ children }: { children: ReactNode }) {
  const value = useMemo(
    () => ({
      id: 'app-root',
      isPresent: true,
      initial: false as const,
      register: () => () => {},
    }),
    []
  );

  return (
    <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>
  );
}
