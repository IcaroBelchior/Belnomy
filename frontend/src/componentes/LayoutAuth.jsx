import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from './Logo';
import Vitrine from './Vitrine';
import '../estilos/auth.css';

// Moldura das telas de entrada: formulário à esquerda e, em telas largas, um verbete da base à direita.
export default function LayoutAuth({ tituloPagina, titulo, subtitulo, children }) {
  useEffect(() => {
    document.title = `${tituloPagina} | Belnomy`;
  }, [tituloPagina]);

  return (
    <div className="auth-pagina">
      <div className="auth">
        <header className="auth-topo">
          <Logo />
        </header>
        <main className="auth-centro">
          <div className="auth-coluna">
            <h1 className="auth-titulo">{titulo}</h1>
            {subtitulo && <p className="auth-subtitulo">{subtitulo}</p>}
            {children}
          </div>
        </main>
        <footer className="auth-rodape">
          <Link to="/termos">Termos de uso</Link>
          <Link to="/privacidade">Privacidade</Link>
        </footer>
      </div>
      <Vitrine />
    </div>
  );
}
