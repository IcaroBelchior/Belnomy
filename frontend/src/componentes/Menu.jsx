import { useEffect, useRef } from 'react';

// Menu flutuante que fecha ao clicar fora ou apertar Esc.
export default function Menu({ aberto, aoFechar, children, className = '' }) {
  const ref = useRef(null);

  useEffect(() => {
    if (!aberto) return undefined;
    const clique = (e) => { if (ref.current && !ref.current.contains(e.target)) aoFechar(); };
    const tecla = (e) => { if (e.key === 'Escape') aoFechar(); };
    document.addEventListener('mousedown', clique);
    document.addEventListener('keydown', tecla);
    ref.current?.querySelector('button')?.focus();
    return () => {
      document.removeEventListener('mousedown', clique);
      document.removeEventListener('keydown', tecla);
    };
  }, [aberto, aoFechar]);

  if (!aberto) return null;
  return <div ref={ref} className={`menu ${className}`} role="menu">{children}</div>;
}

export function ItemMenu({ icone, children, perigo, ...props }) {
  return (
    <button type="button" role="menuitem" className={`menu-item${perigo ? ' menu-item-perigo' : ''}`} {...props}>
      {icone}
      <span>{children}</span>
    </button>
  );
}
