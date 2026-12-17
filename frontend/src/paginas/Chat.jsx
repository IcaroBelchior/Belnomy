import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import Compositor from '../componentes/Compositor';
import Mensagem from '../componentes/Mensagem';
import { api, transmitir } from '../api';
import { useChats } from '../contexto/Chats';
import { useSessao } from '../contexto/Sessao';
import '../estilos/chat.css';

const SUGESTOES = [
  'Paciente com derrame pleural, dispneia e gasometria com acidose metabólica. Qual o diagnóstico prioritário, com NIC e NOC?',
  'Qual a diferença entre Troca de gases prejudicada e Padrão respiratório ineficaz?',
  'Quais intervenções NIC estão ligadas ao diagnóstico Dor aguda?',
];
const iniciadas = new Set();

function saudacao() {
  const h = new Date().getHours();
  return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

// Tela da conversa: começa vazia em "/" e mostra o histórico em "/c/:id".
export default function Chat() {
  const { id } = useParams();
  const chatId = id ? Number(id) : null;
  const local = useLocation();
  const navegar = useNavigate();
  const { usuario, sair } = useSessao();
  const { criar, atualizarLocal, gerandoId, setGerandoId } = useChats();
  const [mensagens, setMensagens] = useState([]);
  const [carregando, setCarregando] = useState(Boolean(chatId));
  const [naoEncontrada, setNaoEncontrada] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [etapa, setEtapa] = useState(null);
  const controle = useRef(null);
  const gerarRef = useRef(null);
  const mensagensRef = useRef(mensagens);
  mensagensRef.current = mensagens;
  const fimRef = useRef(null);
  const listaRef = useRef(null);
  const colado = useRef(true);
  const ocupadoEmOutra = Boolean(gerandoId) && gerandoId !== chatId;

  useEffect(() => {
    document.title = 'Belnomy';
    if (!chatId) { setMensagens([]); setCarregando(false); return undefined; }
    let ativo = true;
    setCarregando(true);
    setNaoEncontrada(false);
    setMensagens((atuais) => atuais.filter((m) => m.chatId === chatId));
    mensagensRef.current = mensagensRef.current.filter((m) => m.chatId === chatId);
    api(`/chats/${chatId}`)
      .then((d) => {
        if (!ativo || mensagensRef.current.some((m) => m.chatId === chatId)) return;
        if (!d.gerando) { setMensagens(d.mensagens); return; }
        const tmpIa = `ia-${Date.now()}`;
        setMensagens([...d.mensagens, { id: tmpIa, chatId, papel: 'ia', conteudo: '', pendente: true }]);
        gerarRef.current(`/chats/${chatId}/acompanhar`, null, null, tmpIa, 'GET');
      })
      .catch((e) => { if (e.status === 401) sair({ semChamar: true }); else if (ativo) setNaoEncontrada(true); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [chatId, sair]);

  useEffect(() => () => {
    if (controle.current) {
      controle.current.motivo = 'navegacao';
      controle.current.abort();
    }
  }, [chatId]);

  useLayoutEffect(() => {
    if (colado.current) fimRef.current?.scrollIntoView({ block: 'end' });
  }, [mensagens, etapa]);

  const trocar = (idTemp, novo) => setMensagens((lista) => lista.map((m) => (m.id === idTemp ? (typeof novo === 'function' ? novo(m) : novo) : m)));

  // Envia o pedido (ou reconecta a uma resposta em andamento) e aplica na tela cada evento recebido.
  const gerar = useCallback(async (caminho, corpo, tmpUsuario, tmpIa, metodo = 'POST') => {
    colado.current = true;
    setGerando(true);
    setEtapa(null);
    setGerandoId(chatId);
    const ctl = new AbortController();
    controle.current = ctl;
    try {
      await transmitir(caminho, corpo, (evento, d) => {
        if (evento === 'usuario') { if (tmpUsuario) trocar(tmpUsuario, d.mensagem); }
        else if (evento === 'etapa') setEtapa(d.texto);
        else if (evento === 'delta') trocar(tmpIa, (m) => ({ ...m, conteudo: m.conteudo + d.texto }));
        else if (evento === 'reinicio') { trocar(tmpIa, (m) => ({ ...m, conteudo: '' })); setEtapa(d.texto); }
        else if (evento === 'titulo') atualizarLocal(chatId, { titulo: d.titulo });
        else if (evento === 'fim') {
          trocar(tmpIa, d.mensagem);
          setGerandoId(null);
          atualizarLocal(chatId, { atualizadoEm: new Date().toISOString() });
        } else if (evento === 'erro') {
          trocar(tmpIa, (m) => ({ ...m, pendente: false, erro: d.erro }));
          setGerandoId(null);
        } else if (evento === 'parado') {
          if (d.mensagem) trocar(tmpIa, d.mensagem);
          else setMensagens((lista) => lista.filter((m) => m.id !== tmpIa));
          setGerandoId(null);
        }
      }, ctl.signal, metodo);
    } catch (e) {
      if (e.status === 401) { sair({ semChamar: true }); return; }
      if (e.status === 409 && e.dados && e.dados.chatId) setGerandoId(e.dados.chatId);
      else setGerandoId(null);
      if (metodo === 'GET') {
        const d = await api(`/chats/${chatId}`).catch(() => null);
        if (d) setMensagens(d.mensagens);
      } else {
        trocar(tmpIa, (m) => ({ ...m, pendente: false, erro: e.message }));
      }
    } finally {
      if (ctl.motivo !== 'navegacao') {
        setMensagens((lista) => lista.map((m) => (m.id === tmpIa && m.pendente ? { ...m, pendente: false } : m)));
      }
      if (controle.current === ctl) controle.current = null;
      setGerando(false);
      setEtapa(null);
    }
  }, [chatId, atualizarLocal, sair, setGerandoId]);
  gerarRef.current = gerar;

  // Pede ao servidor para interromper a resposta; o trecho já escrito volta salvo pelo evento "parado".
  const parar = useCallback(() => {
    if (chatId) api(`/chats/${chatId}/parar`, { metodo: 'POST' }).catch(() => {});
  }, [chatId]);

  const temporarias = () => {
    const agora = Date.now();
    return [`u-${agora}`, `ia-${agora}`];
  };

  // Envia uma mensagem nova (criando a conversa se ainda não existir).
  const enviar = useCallback(async (texto) => {
    if (ocupadoEmOutra) return;
    if (!chatId) {
      const chat = await criar().catch(() => null);
      if (chat) navegar(`/c/${chat.id}`, { state: { iniciar: texto } });
      return;
    }
    const [tmpUsuario, tmpIa] = temporarias();
    setMensagens((lista) => [...lista, { id: tmpUsuario, chatId, papel: 'usuario', conteudo: texto }, { id: tmpIa, chatId, papel: 'ia', conteudo: '', pendente: true }]);
    await gerar(`/chats/${chatId}/mensagens`, { conteudo: texto }, tmpUsuario, tmpIa);
  }, [chatId, criar, navegar, gerar, ocupadoEmOutra]);

  // Troca o texto de uma mensagem do aluno, apaga o que veio depois e gera uma resposta nova.
  const editar = useCallback(async (id, texto) => {
    const [tmpUsuario, tmpIa] = temporarias();
    setMensagens((lista) => {
      const i = lista.findIndex((m) => m.id === id);
      return [...lista.slice(0, i), { id: tmpUsuario, chatId, papel: 'usuario', conteudo: texto }, { id: tmpIa, chatId, papel: 'ia', conteudo: '', pendente: true }];
    });
    await gerar(`/chats/${chatId}/mensagens`, { conteudo: texto, substituir: id }, tmpUsuario, tmpIa);
  }, [chatId, gerar]);

  // Descarta a última resposta e pede outra para a mesma pergunta.
  const regenerar = useCallback(async () => {
    const [, tmpIa] = temporarias();
    setMensagens((lista) => {
      let i = lista.length - 1;
      while (i >= 0 && lista[i].papel !== 'usuario') i--;
      return [...lista.slice(0, i + 1), { id: tmpIa, chatId, papel: 'ia', conteudo: '', pendente: true }];
    });
    await gerar(`/chats/${chatId}/regenerar`, null, null, tmpIa);
  }, [chatId, gerar]);

  // Guarda o polegar (e o comentário) do aluno numa resposta; null desfaz a avaliação.
  const avaliar = useCallback(async (mensagemId, util, comentario = '') => {
    const d = await api(`/chats/${chatId}/mensagens/${mensagemId}/avaliacao`, { metodo: 'POST', corpo: { util, comentario } });
    setMensagens((lista) => lista.map((m) => (m.id === mensagemId ? { ...m, avaliacao: d.avaliacao } : m)));
  }, [chatId]);

  useEffect(() => {
    const texto = local.state && local.state.iniciar;
    if (!texto || !chatId || iniciadas.has(local.key)) return;
    iniciadas.add(local.key);
    navegar(local.pathname, { replace: true, state: null });
    enviar(texto);
  }, [local, chatId, enviar, navegar]);

  function aoRolar() {
    const el = listaRef.current;
    colado.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  if (naoEncontrada) {
    return (
      <main className="chat chat-vazio">
        <div className="chat-inicio">
          <h1 className="chat-saudacao">Conversa não encontrada</h1>
          <p className="chat-apoio">Ela pode ter sido excluída. <Link to="/">Começar uma nova conversa</Link></p>
        </div>
      </main>
    );
  }

  const avisoOcupado = ocupadoEmOutra && (
    <p className="chat-ocupado" role="status">
      Uma resposta está sendo gerada em <Link to={`/c/${gerandoId}`}>outra conversa</Link>. Aguarde ela terminar para enviar uma nova mensagem.
    </p>
  );

  const vazio = !chatId && !mensagens.length;
  if (vazio) {
    return (
      <main className="chat chat-vazio">
        <div className="chat-inicio">
          <h1 className="chat-saudacao">{saudacao()}, {usuario.nome.split(' ')[0]}</h1>
          <p className="chat-apoio">Descreva um caso clínico ou pergunte sobre um diagnóstico, resultado ou intervenção.</p>
          {avisoOcupado}
          <Compositor aoEnviar={enviar} gerando={false} bloqueado={ocupadoEmOutra} autoFoco />
          <ul className="chat-sugestoes" aria-label="Sugestões">
            {SUGESTOES.map((s) => (
              <li key={s}><button type="button" onClick={() => enviar(s)} disabled={ocupadoEmOutra}>{s}</button></li>
            ))}
          </ul>
        </div>
      </main>
    );
  }

  return (
    <main className="chat">
      <div className="chat-lista" ref={listaRef} onScroll={aoRolar}>
        <div className="chat-coluna" aria-live="polite" aria-busy={gerando}>
          {carregando && !mensagens.length ? <p className="chat-carregando">Carregando conversa…</p> : null}
          {mensagens.map((m, i) => (
            <Mensagem
              key={m.id}
              mensagem={m}
              etapa={m.pendente ? etapa : null}
              ocupado={gerando || ocupadoEmOutra}
              ultima={i === mensagens.length - 1}
              aoEditar={editar}
              aoRegenerar={regenerar}
              aoAvaliar={avaliar}
              podeRevisar={Boolean(usuario.revisor)}
            />
          ))}
          <div ref={fimRef} className="chat-fim" />
        </div>
      </div>
      <div className="chat-rodape">
        {avisoOcupado}
        <Compositor aoEnviar={enviar} aoParar={parar} gerando={gerando} bloqueado={ocupadoEmOutra} autoFoco />
        <p className="chat-aviso">O Belnomy pode errar. Confira as informações nas publicações oficiais da NANDA‑I, NIC e NOC.</p>
      </div>
    </main>
  );
}
