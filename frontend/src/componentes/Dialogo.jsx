import { useEffect, useRef } from 'react';

// Janela de confirmação centralizada, com foco preso nela enquanto aberta.
export default function Dialogo({ aberto, titulo, children, aoFechar }) {
  const ref = useRef(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (aberto && !d.open) d.showModal();
    if (!aberto && d.open) d.close();
  }, [aberto]);

  return (
    <dialog ref={ref} className="dialogo" onClose={aoFechar} onCancel={aoFechar} aria-labelledby="dialogo-titulo">
      <h2 id="dialogo-titulo" className="dialogo-titulo">{titulo}</h2>
      {children}
    </dialog>
  );
}
