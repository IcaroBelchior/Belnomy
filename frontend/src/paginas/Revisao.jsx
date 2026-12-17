import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import Botao from '../componentes/Botao';
import { IconeGostei, IconeNaoGostei, IconeVoltar } from '../componentes/Icones';
import { api } from '../api';
import { useSessao } from '../contexto/Sessao';
import '../estilos/configuracoes.css';
import '../estilos/revisao.css';

const FILTROS = [
  ['negativas', 'Com polegar para baixo'],
  ['pendentes', 'Ainda não revisadas'],
  ['revisadas', 'Revisadas'],
];

const data = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

// Lista das análises da IA para revisar, com filtro e paginação.
function ListaRevisao() {
  const [filtro, setFiltro] = useState('negativas');
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let ativo = true;
    setErro('');
    api(`/revisao?filtro=${filtro}&pagina=${pagina}`)
      .then((d) => {
        if (!ativo) return;
        if (filtro === 'negativas' && pagina === 1 && !d.itens.length && d.contagem.pendentes) setFiltro('pendentes');
        else setDados(d);
      })
      .catch((e) => { if (ativo) setErro(e.message); });
    return () => { ativo = false; };
  }, [filtro, pagina]);

  const c = dados && dados.contagem;
  return (
    <main className="cfg">
      <div className="cfg-coluna rev-coluna">
        <h1 className="cfg-titulo">Revisão das respostas</h1>
        <p className="cfg-subtitulo">
          Confira as análises da IA e corrija o que for preciso. Cada caso revisado vira exemplo para a IA em casos parecidos
          (ou fica guardado só para medir a IA). Você não vê quem fez a pergunta.
        </p>
        {c && (
          <p className="rev-placar">
            {c.revisadas} revisada(s) · {c.pendentes} pendente(s){c.revisadas ? ` · a IA acertou o prioritário em ${c.acertos} de ${c.revisadas}` : ''}
          </p>
        )}
        <div className="rev-filtros" role="tablist" aria-label="Filtrar análises">
          {FILTROS.map(([valor, rotulo]) => (
            <button key={valor} type="button" role="tab" aria-selected={filtro === valor} className={`rev-filtro${filtro === valor ? ' rev-filtro-ativo' : ''}`}
              onClick={() => { setFiltro(valor); setPagina(1); }}>
              {rotulo}{c ? ` (${c[valor]})` : ''}
            </button>
          ))}
        </div>
        {erro && <div className="aviso aviso-erro" role="alert">{erro}</div>}
        {dados && !dados.itens.length && <p className="rev-vazio">Nada por aqui.</p>}
        <ul className="rev-lista">
          {dados && dados.itens.map((item) => (
            <li key={item.id}>
              <Link to={`/revisao/${item.id}`} className="rev-item">
                <span className="rev-item-topo">
                  <span>{data(item.criadoEm)}</span>
                  {item.negativas > 0 && <span className="rev-selo rev-selo-ruim"><IconeNaoGostei tamanho={13} /> {item.negativas}</span>}
                  {item.positivas > 0 && <span className="rev-selo"><IconeGostei tamanho={13} /> {item.positivas}</span>}
                  {item.revisao && (
                    <span className={`rev-selo${item.revisao.iaAcertou ? ' rev-selo-bom' : ' rev-selo-ruim'}`}>
                      {item.revisao.iaAcertou ? 'IA acertou' : 'IA errou'}{item.revisao.conjunto === 'teste' ? ' · teste' : ''}{item.revisao.ativa ? '' : ' · desativada'}
                    </span>
                  )}
                </span>
                <span className="rev-item-caso">{item.caso || 'Caso sem texto'}</span>
                {item.prioritario && <span className="rev-item-ia">IA: {item.prioritario.codigo} — {item.prioritario.titulo}</span>}
              </Link>
            </li>
          ))}
        </ul>
        {dados && (pagina > 1 || dados.temMais) && (
          <div className="cfg-acoes rev-paginas">
            <Botao variante="secundario" disabled={pagina === 1} onClick={() => setPagina(pagina - 1)}>Anteriores</Botao>
            <Botao variante="secundario" disabled={!dados.temMais} onClick={() => setPagina(pagina + 1)}>Próximas</Botao>
          </div>
        )}
      </div>
    </main>
  );
}

// Caixas de marcar para escolher códigos de uma lista, mais um campo para códigos que não estão nela.
function EscolhaCodigos({ titulo, opcoes, marcados, sugeridosIa, aoMudar, nome }) {
  const [extra, setExtra] = useState('');
  const alternar = (cod) => aoMudar(marcados.includes(cod) ? marcados.filter((c) => c !== cod) : [...marcados, cod]);
  function acrescentar() {
    const novos = extra.split(/[\s,;]+/).map((c) => c.trim()).filter((c) => /^\d{4,5}$/.test(c) && !marcados.includes(c));
    if (novos.length) aoMudar([...marcados, ...novos]);
    setExtra('');
  }
  const fora = marcados.filter((c) => !opcoes.some((o) => o.codigo === c));
  return (
    <fieldset className="rev-grupo">
      <legend>{titulo}</legend>
      <div className="rev-opcoes">
        {opcoes.map((o) => (
          <label key={o.codigo} className="rev-opcao">
            <input type="checkbox" name={nome} checked={marcados.includes(o.codigo)} onChange={() => alternar(o.codigo)} />
            <span>{o.codigo} — {o.titulo || 'título não encontrado'}{sugeridosIa.includes(o.codigo) ? <em> (IA)</em> : null}</span>
          </label>
        ))}
        {fora.map((cod) => (
          <label key={cod} className="rev-opcao">
            <input type="checkbox" checked onChange={() => alternar(cod)} />
            <span>{cod} (digitado)</span>
          </label>
        ))}
      </div>
      <div className="rev-extra">
        <input className="campo-entrada" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Outro código (ex.: 3140)" aria-label={`Outro código para ${titulo}`}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); acrescentar(); } }} />
        <Botao type="button" variante="secundario" onClick={acrescentar} disabled={!extra.trim()}>Incluir</Botao>
      </div>
    </fieldset>
  );
}

// Tela de uma análise: caso, resposta da IA, comentários dos alunos e o formulário da correção.
function DetalheRevisao({ id }) {
  const navegar = useNavigate();
  const [d, setD] = useState(null);
  const [erro, setErro] = useState('');
  const [form, setForm] = useState(null);
  const [estado, setEstado] = useState({ enviando: false, erro: '', ok: '' });

  const carregar = useCallback(() => api(`/revisao/${id}`).then((x) => {
    setD(x);
    const r = x.revisao;
    setForm({
      prioritario: r ? r.prioritario : x.ia.prioritario,
      secundarios: r ? r.secundarios : x.ia.aplicaveis,
      noc: r ? r.noc : x.ia.noc,
      nic: r ? r.nic : x.ia.nic,
      raciocinio: r ? r.raciocinio || '' : '',
      conjunto: r ? r.conjunto : 'exemplo',
    });
  }).catch((e) => setErro(e.message)), [id]);

  useEffect(() => { carregar(); }, [carregar]);

  async function salvar(e) {
    e.preventDefault();
    setEstado({ enviando: true, erro: '', ok: '' });
    try {
      const r = await api(`/revisao/${id}`, { metodo: 'PUT', corpo: form });
      setEstado({ enviando: false, erro: '', ok: r.mensagem });
      carregar();
    } catch (err) {
      setEstado({ enviando: false, erro: err.message, ok: '' });
    }
  }

  async function desativar() {
    setEstado({ enviando: true, erro: '', ok: '' });
    try {
      const r = await api(`/revisao/${id}`, { metodo: 'DELETE' });
      setEstado({ enviando: false, erro: '', ok: r.mensagem });
      carregar();
    } catch (err) {
      setEstado({ enviando: false, erro: err.message, ok: '' });
    }
  }

  if (erro) return <main className="cfg"><div className="cfg-coluna"><div className="aviso aviso-erro" role="alert">{erro}</div></div></main>;
  if (!d || !form) return <main className="cfg"><div className="cfg-coluna"><p className="rev-vazio">Carregando…</p></div></main>;
  const mudar = (campo) => (valor) => setForm({ ...form, [campo]: valor });
  const diagnosticos = d.opcoes.diagnosticos;
  return (
    <main className="cfg">
      <div className="cfg-coluna rev-coluna">
        <button type="button" className="rev-voltar" onClick={() => navegar('/revisao')}><IconeVoltar tamanho={16} /> Voltar para a lista</button>
        <h1 className="cfg-titulo">Revisar análise</h1>
        <p className="cfg-subtitulo">Feita em {data(d.criadoEm)}.{d.revisao ? ` Já revisada${d.revisao.ativo ? '' : ' (desativada)'}.` : ''}</p>

        <section className="rev-bloco">
          <h2>Caso</h2>
          <p className="rev-caso">{d.caso}</p>
          <p className="rev-detalhe"><strong>Achados que a IA considerou:</strong> {d.achados.join('; ') || 'nenhum'}</p>
          {d.negados.length > 0 && <p className="rev-detalhe"><strong>Negados:</strong> {d.negados.join('; ')}</p>}
        </section>

        {d.comentarios.length > 0 && (
          <section className="rev-bloco">
            <h2>O que os alunos acharam</h2>
            <ul className="rev-comentarios">
              {d.comentarios.map((c, i) => (
                <li key={i}>
                  {c.util ? <IconeGostei tamanho={15} aria-label="Ajudou" /> : <IconeNaoGostei tamanho={15} aria-label="Não ajudou" />}
                  <span>{c.comentario || <em>sem comentário</em>}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <details className="rev-bloco rev-resposta">
          <summary>Resposta da IA</summary>
          <div className="msg-texto"><ReactMarkdown remarkPlugins={[remarkGfm]}>{d.resposta}</ReactMarkdown></div>
        </details>

        <form className="rev-bloco rev-form" onSubmit={salvar}>
          <h2>Sua correção</h2>
          <p className="rev-detalhe">Os itens marcados com (IA) são os que a IA sugeriu. Marque o que você esperaria como resposta certa.</p>
          <fieldset className="rev-grupo">
            <legend>Diagnóstico prioritário</legend>
            <div className="rev-opcoes">
              {diagnosticos.map((o) => (
                <label key={o.codigo} className="rev-opcao">
                  <input type="radio" name="prioritario" checked={form.prioritario === o.codigo} onChange={() => setForm({ ...form, prioritario: o.codigo, secundarios: form.secundarios.filter((c) => c !== o.codigo) })} />
                  <span>{o.codigo} — {o.titulo}{d.ia.prioritario === o.codigo ? <em> (IA)</em> : null}</span>
                </label>
              ))}
            </div>
            <div className="rev-extra">
              <input className="campo-entrada" placeholder="Ou digite outro código (5 dígitos)" aria-label="Outro código de diagnóstico prioritário"
                value={diagnosticos.some((o) => o.codigo === form.prioritario) ? '' : form.prioritario}
                onChange={(e) => setForm({ ...form, prioritario: e.target.value.replace(/\D/g, '').slice(0, 5) })} />
            </div>
          </fieldset>
          <EscolhaCodigos titulo="Outros diagnósticos aplicáveis" nome="secundarios" opcoes={diagnosticos.filter((o) => o.codigo !== form.prioritario)}
            marcados={form.secundarios} sugeridosIa={d.ia.aplicaveis} aoMudar={mudar('secundarios')} />
          <EscolhaCodigos titulo="NOC esperados" nome="noc" opcoes={d.opcoes.noc} marcados={form.noc} sugeridosIa={d.ia.noc} aoMudar={mudar('noc')} />
          <EscolhaCodigos titulo="NIC esperadas" nome="nic" opcoes={d.opcoes.nic} marcados={form.nic} sugeridosIa={d.ia.nic} aoMudar={mudar('nic')} />
          <label className="rev-grupo rev-raciocinio">
            <span>Raciocínio (opcional): por que esse é o prioritário?</span>
            <textarea rows={3} maxLength={3000} value={form.raciocinio} onChange={(e) => setForm({ ...form, raciocinio: e.target.value })} />
          </label>
          <fieldset className="rev-grupo">
            <legend>Como usar este caso</legend>
            <label className="rev-opcao">
              <input type="radio" name="conjunto" checked={form.conjunto === 'exemplo'} onChange={() => setForm({ ...form, conjunto: 'exemplo' })} />
              <span>Ensinar a IA: usar como exemplo em casos parecidos</span>
            </label>
            <label className="rev-opcao">
              <input type="radio" name="conjunto" checked={form.conjunto === 'teste'} onChange={() => setForm({ ...form, conjunto: 'teste' })} />
              <span>Só medir a IA: guardar como caso de teste, sem mostrar a ela</span>
            </label>
          </fieldset>
          {estado.erro && <div className="aviso aviso-erro" role="alert">{estado.erro}</div>}
          {estado.ok && <div className="aviso aviso-info" role="status">{estado.ok}</div>}
          <div className="cfg-acoes">
            {d.revisao && d.revisao.ativo && <Botao type="button" variante="secundario" onClick={desativar} disabled={estado.enviando}>Desativar revisão</Botao>}
            <Botao type="submit" carregando={estado.enviando} disabled={!/^\d{5}$/.test(form.prioritario)}>Salvar revisão</Botao>
          </div>
        </form>
      </div>
    </main>
  );
}

// Área dos revisores: lista em /revisao e a análise em /revisao/:id.
export default function Revisao() {
  const { id } = useParams();
  const { usuario } = useSessao();
  useEffect(() => { document.title = 'Revisão · Belnomy'; }, []);
  if (!usuario.revisor) {
    return (
      <main className="cfg">
        <div className="cfg-coluna">
          <h1 className="cfg-titulo">Revisão das respostas</h1>
          <p className="cfg-subtitulo">Esta área é só para revisores. <Link to="/">Voltar para as conversas</Link></p>
        </div>
      </main>
    );
  }
  return id ? <DetalheRevisao id={id} /> : <ListaRevisao />;
}
