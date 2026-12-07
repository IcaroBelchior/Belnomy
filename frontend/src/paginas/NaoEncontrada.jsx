import { Link } from 'react-router-dom';
import LayoutAuth from '../componentes/LayoutAuth';

export default function NaoEncontrada() {
  return (
    <LayoutAuth tituloPagina="Página não encontrada" titulo="Página não encontrada" subtitulo="O endereço pode estar errado ou a página não existe mais.">
      <Link to="/" className="botao botao-principal" style={{ width: '100%', textDecoration: 'none' }}>Voltar para o início</Link>
    </LayoutAuth>
  );
}
