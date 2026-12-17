import { useState } from 'react';
import { Link, Outlet, useMatch } from 'react-router-dom';
import BarraLateral from './BarraLateral';
import { IconeMais, IconeMenu } from './Icones';
import { ProvedorChats, useChats } from '../contexto/Chats';
import '../estilos/app.css';

function TopoCelular({ aoAbrir }) {
  const { chats } = useChats();
  const rota = useMatch('/c/:id');
  const config = useMatch('/configuracoes');
  const revisao = useMatch('/revisao/*');
  const chat = rota ? chats.find((c) => String(c.id) === rota.params.id) : null;
  const titulo = config ? 'Configurações' : revisao ? 'Revisão' : chat ? chat.titulo || 'Nova conversa' : 'Belnomy';
  return (
    <header className="topo-celular">
      <button type="button" className="botao-icone" onClick={aoAbrir} aria-label="Abrir conversas"><IconeMenu /></button>
      <span className="topo-titulo">{titulo}</span>
      <Link to="/" className="botao-icone" aria-label="Nova conversa"><IconeMais /></Link>
    </header>
  );
}

// Estrutura das telas logadas: barra lateral com as conversas e o conteúdo ao lado.
export default function LayoutApp() {
  const [lateralAberta, setLateralAberta] = useState(false);
  return (
    <ProvedorChats>
      <div className="app">
        <BarraLateral aberta={lateralAberta} aoFechar={() => setLateralAberta(false)} />
        <div className="app-principal">
          <TopoCelular aoAbrir={() => setLateralAberta(true)} />
          <Outlet />
        </div>
      </div>
    </ProvedorChats>
  );
}
