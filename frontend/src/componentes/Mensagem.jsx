import { memo, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Marca, MarcaPensando } from './Logo';
import Botao from './Botao';
import { IconeCerto, IconeCopiar, IconeGostei, IconeLapis, IconeNaoGostei, IconeRefazer, IconeRevisar } from './Icones';

function BotaoCopiar({ texto }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1600);
    } catch {
      setCopiado(false);
    }
  }
  return (
    <button type="button" className="acao-mensagem" onClick={copiar}>
      {copiado ? <IconeCerto tamanho={15} /> : <IconeCopiar tamanho={15} />}
      {copiado ? 'Copiado' : 'Copiar'}
    </button>
  );
}

const Markdown = memo(({ texto }) => (
  <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ node, ...p }) => <a {...p} target="_blank" rel="noreferrer" /> }}>
    {texto}
  </ReactMarkdown>
));

// Caixa para reescrever uma mensagem do aluno no lugar do balão.
function EdicaoMensagem({ textoInicial, aoSalvar, aoCancelar }) {
  const [texto, setTexto] = useState(textoInicial);
  const ref = useRef(null);

  useEffect(() => {
    const t = ref.current;
    t.style.height = 'auto';
    t.style.height = `${Math.min(t.scrollHeight, 320)}px`;
  }, [texto]);

  useEffect(() => {
    const t = ref.current;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  }, []);

  const valido = texto.trim() && texto.trim() !== textoInicial.trim() && texto.length <= 8000;
  return (
    <form className="msg-edicao" onSubmit={(e) => { e.preventDefault(); if (valido) aoSalvar(texto.trim()); }}>
      <label className="visualmente-oculto" htmlFor="editar-mensagem">Editar mensagem</label>
      <textarea
        id="editar-mensagem" ref={ref} value={texto} rows={2}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') aoCancelar(); }}
      />
      <div className="msg-edicao-acoes">
        <Botao type="button" variante="secundario" onClick={aoCancelar}>Cancelar</Botao>
        <Botao type="submit" disabled={!valido}>Enviar</Botao>
      </div>
    </form>
  );
}

// Polegares para o aluno dizer se a resposta ajudou; no polegar para baixo, pede um comentário opcional.
function AvaliacaoResposta({ id, avaliacao, aoAvaliar }) {
  const [comentando, setComentando] = useState(false);
  const [comentario, setComentario] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState('');
  const util = avaliacao ? avaliacao.util : null;

  async function avaliar(valor, texto = '') {
    setEnviando(true);
    setAviso('');
    try {
      await aoAvaliar(valor, texto);
      if (valor !== null) setAviso('Obrigado! Isso ajuda a melhorar o Belnomy.');
    } catch (e) {
      setAviso(e.message);
    } finally {
      setEnviando(false);
    }
  }

  function clicar(valor) {
    if (util === valor) { setComentando(false); avaliar(null); return; }
    if (valor === false) { setComentario(''); setComentando(true); }
    avaliar(valor);
  }

  return (
    <>
      <button type="button" className={`acao-mensagem${util === true ? ' acao-ativa' : ''}`} onClick={() => clicar(true)} disabled={enviando}
        aria-pressed={util === true} aria-label="A resposta ajudou" title="A resposta ajudou">
        <IconeGostei tamanho={15} />
      </button>
      <button type="button" className={`acao-mensagem${util === false ? ' acao-ativa' : ''}`} onClick={() => clicar(false)} disabled={enviando}
        aria-pressed={util === false} aria-label="A resposta não ajudou" title="A resposta não ajudou">
        <IconeNaoGostei tamanho={15} />
      </button>
      {comentando && (
        <form className="msg-avaliacao" onSubmit={async (e) => { e.preventDefault(); await avaliar(false, comentario.trim()); setComentando(false); }}>
          <label htmlFor={`comentario-${id}`}>O que estava errado ou faltou? (opcional)</label>
          <textarea id={`comentario-${id}`} rows={2} maxLength={1000} value={comentario} onChange={(e) => setComentario(e.target.value)} autoFocus
            placeholder="Ex.: o prioritário deveria ser Troca de gases prejudicada" />
          <div className="msg-avaliacao-acoes">
            <Botao type="button" variante="secundario" onClick={() => setComentando(false)}>Pular</Botao>
            <Botao type="submit" carregando={enviando}>Enviar</Botao>
          </div>
        </form>
      )}
      {aviso && !comentando && <span className="msg-agradecimento" role="status">{aviso}</span>}
    </>
  );
}

// Uma mensagem da conversa: balão do aluno ou resposta do Belnomy, com as ações de cada uma.
export default function Mensagem({ mensagem, etapa, ocupado, ultima, aoEditar, aoRegenerar, aoAvaliar, podeRevisar }) {
  const [editando, setEditando] = useState(false);
  const salva = typeof mensagem.id === 'number';

  if (mensagem.papel === 'usuario') {
    if (editando) {
      return (
        <div className="msg msg-usuario">
          <EdicaoMensagem
            textoInicial={mensagem.conteudo}
            aoCancelar={() => setEditando(false)}
            aoSalvar={(texto) => { setEditando(false); aoEditar(mensagem.id, texto); }}
          />
        </div>
      );
    }
    return (
      <div className="msg msg-usuario">
        <div className="msg-balao">{mensagem.conteudo}</div>
        {salva && (
          <div className="msg-acoes msg-acoes-usuario">
            <BotaoCopiar texto={mensagem.conteudo} />
            <button type="button" className="acao-mensagem" onClick={() => setEditando(true)} disabled={ocupado}>
              <IconeLapis tamanho={15} />
              Editar
            </button>
          </div>
        )}
      </div>
    );
  }

  const { dados, conteudo, pendente, erro } = mensagem;
  const esperando = pendente && !conteudo && !erro;
  const achados = dados && dados.tipo === 'analise' ? dados.achados || [] : [];
  const exemplos = dados && dados.tipo === 'analise' ? dados.exemplos || [] : [];
  const casoAtualizado = dados && dados.tipo === 'analise' && dados.mudancasCaso ? dados.caso : null;
  const podeRefazer = ultima && !pendente && !ocupado;
  const salvaIa = salva && !pendente && conteudo && !(dados && dados.interrompida);

  return (
    <div className="msg msg-ia">
      {pendente ? <MarcaPensando className="msg-marca" tamanho={22} /> : <Marca className="msg-marca" tamanho={22} />}
      <div className="msg-corpo">
        {esperando && <p className="msg-etapa" role="status">{etapa || 'Pensando'}</p>}
        {achados.length > 0 && (
          <details className="msg-achados">
            <summary>Achados considerados na análise ({achados.length})</summary>
            <ul>{achados.map((a) => <li key={a}>{a}</li>)}</ul>
            {dados.negados && dados.negados.length > 0 && (
              <p className="msg-exemplos">Negados no caso (não contam como evidência): {dados.negados.join('; ')}.</p>
            )}
            {casoAtualizado && <p className="msg-exemplos">Caso considerado depois da sua mudança: {casoAtualizado}</p>}
            {exemplos.length > 0 && (
              <p className="msg-exemplos">
                Também comparado com {exemplos.length === 1 ? 'um caso parecido validado' : `${exemplos.length} casos parecidos validados`} por enfermeiro(a): {exemplos.map((e) => e.titulo).join('; ')}.
              </p>
            )}
          </details>
        )}
        {conteudo && (
          <div className="msg-texto">
            <Markdown texto={conteudo} />
          </div>
        )}
        {erro && <p className="msg-erro" role="alert">{erro}</p>}
        {dados && dados.interrompida && <p className="msg-nota">Resposta interrompida.</p>}
        {dados && dados.avisos && dados.tipo === 'resposta' && dados.avisos.length > 0 && (
          <p className="msg-nota msg-nota-alerta">
            Conferência automática: {dados.avisos.join('; ')}. Confira esses códigos nas publicações oficiais.
          </p>
        )}
        {!pendente && (conteudo || erro) && (
          <div className="msg-acoes">
            {conteudo && <BotaoCopiar texto={conteudo} />}
            {salvaIa && aoAvaliar && <AvaliacaoResposta id={mensagem.id} avaliacao={mensagem.avaliacao} aoAvaliar={(util, comentario) => aoAvaliar(mensagem.id, util, comentario)} />}
            {salvaIa && podeRevisar && dados && dados.tipo === 'analise' && dados.estrutura && (
              <Link className="acao-mensagem" to={`/revisao/${mensagem.id}`}>
                <IconeRevisar tamanho={15} />
                Revisar
              </Link>
            )}
            {podeRefazer && (
              <button type="button" className="acao-mensagem" onClick={aoRegenerar}>
                <IconeRefazer tamanho={15} />
                Tentar novamente
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
