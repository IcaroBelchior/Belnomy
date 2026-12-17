import { useCallback, useState } from 'react';
import { Link, NavLink, useMatch, useNavigate } from 'react-router-dom';
import { Logo, MarcaPensando } from './Logo';
import Menu, { ItemMenu } from './Menu';
import Dialogo from './Dialogo';
import Botao from './Botao';
import { IconeDocumento, IconeEngrenagem, IconeFechar, IconeLapis, IconeLixeira, IconeMais, IconeMais3, IconeRevisar, IconeSair } from './Icones';
import { useChats } from '../contexto/Chats';
import { useSessao } from '../contexto/Sessao';

const DIA = 24 * 60 * 60 * 1000;

// Separa as conversas em grupos pela data da última atividade.
function agrupar(chats) {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const grupos = [
    { nome: 'Hoje', desde: hoje.getTime(), itens: [] },
    { nome: 'Ontem', desde: hoje.getTime() - DIA, itens: [] },
    { nome: 'Últimos 7 dias', desde: hoje.getTime() - 7 * DIA, itens: [] },
    { nome: 'Últimos 30 dias', desde: hoje.getTime() - 30 * DIA, itens: [] },
    { nome: 'Mais antigas', desde: -Infinity, itens: [] },
  ];
  for (const c of chats) {
    const quando = new Date(c.atualizadoEm).getTime();
    grupos.find((g) => quando >= g.desde).itens.push(c);
  }
  return grupos.filter((g) => g.itens.length);
}

function ItemConversa({ chat, gerando, aoNavegar, aoExcluir }) {
  const { renomear } = useChats();
  const [menu, setMenu] = useState(false);
  const [editando, setEditando] = useState(false);
  const [titulo, setTitulo] = useState('');
  const fecharMenu = useCallback(() => setMenu(false), []);
  const nome = chat.titulo || 'Nova conversa';

  async function salvar() {
    const novo = titulo.trim();
    setEditando(false);
    if (novo && novo !== chat.titulo) await renomear(chat.id, novo).catch(() => {});
  }

  if (editando) {
    return (
      <li className="lateral-item">
        <input
          className="lateral-renomear" value={titulo} maxLength={80} autoFocus aria-label="Novo título da conversa"
          onChange={(e) => setTitulo(e.target.value)} onBlur={salvar}
          onKeyDown={(e) => { if (e.key === 'Enter') salvar(); if (e.key === 'Escape') setEditando(false); }}
        />
      </li>
    );
  }

  return (
    <li className={`lateral-item${menu ? ' lateral-item-menu' : ''}`}>
      <NavLink to={`/c/${chat.id}`} className="lateral-link" onClick={aoNavegar} title={nome}>{nome}</NavLink>
      {gerando && <MarcaPensando className="lateral-gerando" tamanho={16} />}
      <button type="button" className="lateral-opcoes" aria-label={`Opções da conversa ${nome}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
        <IconeMais3 tamanho={18} />
      </button>
      <Menu aberto={menu} aoFechar={fecharMenu} className="menu-conversa">
        <ItemMenu icone={<IconeLapis tamanho={16} />} onClick={() => { setMenu(false); setTitulo(nome); setEditando(true); }}>Renomear</ItemMenu>
        <ItemMenu icone={<IconeLixeira tamanho={16} />} perigo onClick={() => { setMenu(false); aoExcluir(chat); }}>Excluir</ItemMenu>
      </Menu>
    </li>
  );
}

// Barra lateral com nova conversa, histórico agrupado e menu da conta.
export default function BarraLateral({ aberta, aoFechar }) {
  const { chats, carregando, excluir, gerandoId } = useChats();
  const { usuario, sair } = useSessao();
  const navegar = useNavigate();
  const rota = useMatch('/c/:id');
  const id = rota ? rota.params.id : null;
  const [menuConta, setMenuConta] = useState(false);
  const [paraExcluir, setParaExcluir] = useState(null);
  const [excluindo, setExcluindo] = useState(false);
  const fecharMenuConta = useCallback(() => setMenuConta(false), []);

  async function confirmarExclusao() {
    setExcluindo(true);
    try {
      await excluir(paraExcluir.id);
      if (String(paraExcluir.id) === id) navegar('/');
    } finally {
      setExcluindo(false);
      setParaExcluir(null);
    }
  }

  return (
    <>
      <aside className={`lateral${aberta ? ' lateral-aberta' : ''}`} aria-label="Conversas">
        <div className="lateral-topo">
          <Logo tamanho={24} />
          <button type="button" className="lateral-fechar" onClick={aoFechar} aria-label="Fechar menu"><IconeFechar /></button>
        </div>

        <Link to="/" className="lateral-nova" onClick={aoFechar}>
          <IconeMais tamanho={18} />
          Nova conversa
        </Link>

        <nav className="lateral-lista">
          {!carregando && !chats.length && <p className="lateral-vazia">Suas conversas vão aparecer aqui.</p>}
          {agrupar(chats).map((g) => (
            <section key={g.nome}>
              <h2 className="lateral-grupo">{g.nome}</h2>
              <ul>
                {g.itens.map((c) => <ItemConversa key={c.id} chat={c} gerando={c.id === gerandoId} aoNavegar={aoFechar} aoExcluir={setParaExcluir} />)}
              </ul>
            </section>
          ))}
        </nav>

        <div className="lateral-conta">
          <button type="button" className="conta-botao" onClick={() => setMenuConta(!menuConta)} aria-haspopup="menu" aria-expanded={menuConta}>
            <span className="conta-avatar" aria-hidden="true">{usuario.nome.trim().charAt(0).toUpperCase()}</span>
            <span className="conta-textos">
              <span className="conta-nome">{usuario.nome}</span>
              <span className="conta-email">{usuario.email}</span>
            </span>
          </button>
          <Menu aberto={menuConta} aoFechar={fecharMenuConta} className="menu-conta">
            <ItemMenu icone={<IconeEngrenagem tamanho={16} />} onClick={() => { setMenuConta(false); aoFechar(); navegar('/configuracoes'); }}>Configurações</ItemMenu>
            {usuario.revisor && (
              <ItemMenu icone={<IconeRevisar tamanho={16} />} onClick={() => { setMenuConta(false); aoFechar(); navegar('/revisao'); }}>Revisão das respostas</ItemMenu>
            )}
            <ItemMenu icone={<IconeDocumento tamanho={16} />} onClick={() => { setMenuConta(false); navegar('/termos'); }}>Termos e privacidade</ItemMenu>
            <ItemMenu icone={<IconeSair tamanho={16} />} onClick={() => sair()}>Sair</ItemMenu>
          </Menu>
        </div>
      </aside>
      {aberta && <div className="lateral-fundo" onClick={aoFechar} aria-hidden="true" />}

      <Dialogo aberto={Boolean(paraExcluir)} titulo="Excluir conversa?" aoFechar={() => setParaExcluir(null)}>
        <p className="dialogo-texto">
          A conversa <strong>{paraExcluir?.titulo || 'Nova conversa'}</strong> e todas as mensagens dela serão apagadas. Não dá para desfazer.
        </p>
        <div className="dialogo-acoes">
          <Botao variante="secundario" onClick={() => setParaExcluir(null)}>Cancelar</Botao>
          <Botao variante="perigo" carregando={excluindo} onClick={confirmarExclusao}>Excluir</Botao>
        </div>
      </Dialogo>
    </>
  );
}
