import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Logo } from './Logo';
import { ATUALIZADO_EM } from '../config/contato';
import '../estilos/documento.css';

// Moldura das páginas de leitura (termos e privacidade): cabeçalho simples e texto em coluna estreita.
export default function LayoutDocumento({ titulo, resumo, children }) {
  const navegar = useNavigate();

  useEffect(() => {
    document.title = `${titulo} | Belnomy`;
    window.scrollTo(0, 0);
  }, [titulo]);

  function voltar() {
    if (window.history.length > 1) navegar(-1);
    else navegar('/');
  }

  return (
    <div className="doc">
      <header className="doc-topo">
        <Logo />
        <button type="button" className="doc-voltar" onClick={voltar}>Voltar</button>
      </header>
      <main className="doc-corpo">
        <h1 className="doc-titulo">{titulo}</h1>
        <p className="doc-data">Atualizado em {ATUALIZADO_EM}</p>
        {resumo && <p className="doc-resumo">{resumo}</p>}
        {children}
      </main>
      <footer className="doc-rodape">
        <Link to="/termos">Termos de uso</Link>
        <Link to="/privacidade">Privacidade</Link>
      </footer>
    </div>
  );
}
