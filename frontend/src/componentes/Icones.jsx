// Ícones de traço simples, todos em 20 x 20 e na cor do texto.
function Icone({ children, tamanho = 20, ...props }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {children}
    </svg>
  );
}

export const IconeMais = (p) => <Icone {...p}><path d="M12 5v14M5 12h14" /></Icone>;
export const IconeMenu = (p) => <Icone {...p}><path d="M4 7h16M4 12h16M4 17h10" /></Icone>;
export const IconeFechar = (p) => <Icone {...p}><path d="M6 6l12 12M18 6 6 18" /></Icone>;
export const IconeEnviar = (p) => <Icone {...p}><path d="M12 19V5M6 11l6-6 6 6" /></Icone>;
export const IconeParar = (p) => <Icone {...p}><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none" /></Icone>;
export const IconeCopiar = (p) => <Icone {...p}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></Icone>;
export const IconeCerto = (p) => <Icone {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Icone>;
export const IconeMais3 = (p) => <Icone {...p}><circle cx="5" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="19" cy="12" r="1.2" fill="currentColor" /></Icone>;
export const IconeLapis = (p) => <Icone {...p}><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="m13.5 6.5 4 4" /></Icone>;
export const IconeLixeira = (p) => <Icone {...p}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Icone>;
export const IconeEngrenagem = (p) => <Icone {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></Icone>;
export const IconeSair = (p) => <Icone {...p}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></Icone>;
export const IconeDocumento = (p) => <Icone {...p}><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></Icone>;
export const IconeVoltar = (p) => <Icone {...p}><path d="M15 6l-6 6 6 6" /></Icone>;
export const IconeRefazer = (p) => <Icone {...p}><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v5h-5" /></Icone>;
export const IconeGostei = (p) => <Icone {...p}><path d="M7 11v9H4v-9h3zM7 11l4-7a2 2 0 0 1 3 1.7L13.4 10H19a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 17.8 20H7" /></Icone>;
export const IconeNaoGostei = (p) => <Icone {...p}><path d="M17 13V4h3v9h-3zM17 13l-4 7a2 2 0 0 1-3-1.7l.6-4.3H5a2 2 0 0 1-2-2.3l1.2-6A2 2 0 0 1 6.2 4H17" /></Icone>;
export const IconeRevisar = (p) => <Icone {...p}><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1M9 12l2 2 4-4" /></Icone>;
