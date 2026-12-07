import { useId, useState } from 'react';

function IconeOlho({ aberto }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {!aberto && <path d="M4 20 20 4" />}
    </svg>
  );
}

// Campo de formulário com rótulo, dica, erro e botão de mostrar senha.
export default function Campo({ rotulo, erro, dica, acao, tipo = 'text', ...props }) {
  const id = useId();
  const [mostrar, setMostrar] = useState(false);
  const ehSenha = tipo === 'password';
  const descricao = erro ? `${id}-erro` : dica ? `${id}-dica` : undefined;

  const entrada = (
    <input
      id={id}
      className="campo-entrada"
      type={ehSenha && mostrar ? 'text' : tipo}
      aria-invalid={erro ? 'true' : undefined}
      aria-describedby={descricao}
      {...props}
    />
  );

  return (
    <div className="campo">
      <div className="campo-cabecalho">
        <label className="campo-rotulo" htmlFor={id}>{rotulo}</label>
        {acao && <span className="campo-acao">{acao}</span>}
      </div>
      {ehSenha ? (
        <div className="campo-caixa">
          {entrada}
          <button type="button" className="campo-olho" onClick={() => setMostrar(!mostrar)} aria-label={mostrar ? 'Esconder senha' : 'Mostrar senha'}>
            <IconeOlho aberto={mostrar} />
          </button>
        </div>
      ) : entrada}
      {erro ? <span id={`${id}-erro`} className="campo-erro">{erro}</span> : dica && <span id={`${id}-dica`} className="campo-dica">{dica}</span>}
    </div>
  );
}
