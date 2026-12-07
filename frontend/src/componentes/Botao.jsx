// Botão com estado de carregamento.
export default function Botao({ carregando, variante = 'principal', children, ...props }) {
  return (
    <button className={`botao botao-${variante}`} disabled={carregando || props.disabled} aria-busy={carregando || undefined} {...props}>
      {carregando && <span className="carregando" aria-hidden="true" />}
      {children}
    </button>
  );
}
