import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Campo from '../componentes/Campo';
import Botao from '../componentes/Botao';
import Dialogo from '../componentes/Dialogo';
import { api, baixarArquivo } from '../api';
import { useSessao } from '../contexto/Sessao';
import '../estilos/configuracoes.css';

const dataCurta = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });

function quando(iso) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 2) return 'agora';
  if (min < 60) return `há ${min} minutos`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} ${h === 1 ? 'hora' : 'horas'}`;
  const d = Math.round(h / 24);
  if (d < 30) return `há ${d} ${d === 1 ? 'dia' : 'dias'}`;
  return `em ${dataCurta(iso)}`;
}

// Hook para formulários: guarda erros, mensagem de sucesso e estado de envio.
function useEnvio() {
  const [estado, setEstado] = useState({ enviando: false, erros: {}, erro: '', ok: '' });
  async function executar(acao) {
    setEstado({ enviando: true, erros: {}, erro: '', ok: '' });
    try {
      const ok = await acao();
      setEstado({ enviando: false, erros: {}, erro: '', ok: ok || '' });
      return true;
    } catch (e) {
      setEstado({ enviando: false, erros: e.campos || {}, erro: Object.keys(e.campos || {}).length ? '' : e.message, ok: '' });
      return false;
    }
  }
  return [estado, executar, setEstado];
}

function Secao({ titulo, descricao, children }) {
  return (
    <section className="cfg-secao">
      <div className="cfg-secao-cabecalho">
        <h2>{titulo}</h2>
        {descricao && <p>{descricao}</p>}
      </div>
      <div className="cfg-secao-corpo">{children}</div>
    </section>
  );
}

function Retorno({ estado }) {
  if (estado.erro) return <div className="aviso aviso-erro" role="alert">{estado.erro}</div>;
  if (estado.ok) return <div className="aviso aviso-ok" role="status">{estado.ok}</div>;
  return null;
}

function Perfil() {
  const { usuario, setUsuario } = useSessao();
  const [nome, setNome] = useState(usuario.nome);
  const [estado, executar] = useEnvio();
  const mudou = nome.trim() !== usuario.nome;
  return (
    <form className="cfg-form" noValidate onSubmit={(e) => {
      e.preventDefault();
      executar(async () => {
        const d = await api('/conta/perfil', { metodo: 'PATCH', corpo: { nome } });
        setUsuario(d.usuario);
        setNome(d.usuario.nome);
        return 'Nome atualizado.';
      });
    }}>
      <Campo rotulo="Nome" autoComplete="name" value={nome} onChange={(e) => setNome(e.target.value)} erro={estado.erros.nome} />
      <Retorno estado={estado} />
      <div className="cfg-acoes"><Botao type="submit" carregando={estado.enviando} disabled={!mudou}>Salvar nome</Botao></div>
    </form>
  );
}

function Email() {
  const { usuario } = useSessao();
  const [aberto, setAberto] = useState(false);
  const [dados, setDados] = useState({ novoEmail: '', senha: '' });
  const [estado, executar, setEstado] = useEnvio();
  if (!aberto) {
    return (
      <div className="cfg-linha">
        <div>
          <p className="cfg-valor">{usuario.email}</p>
          {estado.ok && <p className="cfg-sucesso" role="status">{estado.ok}</p>}
        </div>
        <Botao variante="secundario" onClick={() => { setAberto(true); setEstado({ enviando: false, erros: {}, erro: '', ok: '' }); }}>Alterar e-mail</Botao>
      </div>
    );
  }
  return (
    <form className="cfg-form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      const ok = await executar(async () => (await api('/conta/email', { metodo: 'POST', corpo: dados })).mensagem);
      if (ok) { setAberto(false); setDados({ novoEmail: '', senha: '' }); }
    }}>
      <Campo rotulo="Novo e-mail" tipo="email" autoComplete="email" value={dados.novoEmail} onChange={(e) => setDados({ ...dados, novoEmail: e.target.value })} erro={estado.erros.novoEmail} autoFocus />
      <Campo rotulo="Senha atual" tipo="password" autoComplete="current-password" value={dados.senha} onChange={(e) => setDados({ ...dados, senha: e.target.value })} erro={estado.erros.senha} dica="Enviaremos um link de confirmação para o novo endereço. A troca só vale depois do clique." />
      <Retorno estado={estado} />
      <div className="cfg-acoes">
        <Botao variante="secundario" type="button" onClick={() => setAberto(false)}>Cancelar</Botao>
        <Botao type="submit" carregando={estado.enviando}>Enviar link</Botao>
      </div>
    </form>
  );
}

function Senha() {
  const [aberto, setAberto] = useState(false);
  const [dados, setDados] = useState({ senhaAtual: '', novaSenha: '' });
  const [estado, executar, setEstado] = useEnvio();
  if (!aberto) {
    return (
      <div className="cfg-linha">
        <div>
          <p className="cfg-valor">••••••••</p>
          {estado.ok && <p className="cfg-sucesso" role="status">{estado.ok}</p>}
        </div>
        <Botao variante="secundario" onClick={() => { setAberto(true); setEstado({ enviando: false, erros: {}, erro: '', ok: '' }); }}>Alterar senha</Botao>
      </div>
    );
  }
  return (
    <form className="cfg-form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      const ok = await executar(async () => (await api('/conta/senha', { metodo: 'POST', corpo: dados })).mensagem);
      if (ok) { setAberto(false); setDados({ senhaAtual: '', novaSenha: '' }); }
    }}>
      <Campo rotulo="Senha atual" tipo="password" autoComplete="current-password" value={dados.senhaAtual} onChange={(e) => setDados({ ...dados, senhaAtual: e.target.value })} erro={estado.erros.senhaAtual} autoFocus />
      <Campo rotulo="Nova senha" tipo="password" autoComplete="new-password" value={dados.novaSenha} onChange={(e) => setDados({ ...dados, novaSenha: e.target.value })} erro={estado.erros.novaSenha} dica="Pelo menos 8 caracteres, com letras e números. Os outros aparelhos serão desconectados." />
      <Retorno estado={estado} />
      <div className="cfg-acoes">
        <Botao variante="secundario" type="button" onClick={() => setAberto(false)}>Cancelar</Botao>
        <Botao type="submit" carregando={estado.enviando}>Salvar senha</Botao>
      </div>
    </form>
  );
}

function Aparelhos() {
  const { sair } = useSessao();
  const navegar = useNavigate();
  const [lista, setLista] = useState(null);
  const [confirmar, setConfirmar] = useState(false);
  const [estado, executar] = useEnvio();

  useEffect(() => {
    api('/conta/dispositivos').then((d) => setLista(d.dispositivos)).catch(() => setLista([]));
  }, []);

  return (
    <>
      {lista === null ? <p className="cfg-valor-secundario">Carregando…</p> : (
        <ul className="cfg-aparelhos">
          {lista.map((d, i) => (
            <li key={i}>
              <span className="cfg-valor">{d.descricao}{d.atual && <span className="cfg-etiqueta">Este aparelho</span>}</span>
              <span className="cfg-valor-secundario">Último acesso {quando(d.ultimoAcesso)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="cfg-acoes cfg-acoes-esquerda">
        <Botao variante="secundario" onClick={() => setConfirmar(true)}>Sair de todos os aparelhos</Botao>
      </div>
      <Dialogo aberto={confirmar} titulo="Sair de todos os aparelhos?" aoFechar={() => setConfirmar(false)}>
        <p className="dialogo-texto">Todas as sessões serão encerradas, inclusive esta. Você vai precisar entrar de novo em cada aparelho.</p>
        <Retorno estado={estado} />
        <div className="dialogo-acoes">
          <Botao variante="secundario" onClick={() => setConfirmar(false)}>Cancelar</Botao>
          <Botao carregando={estado.enviando} onClick={() => executar(async () => {
            await api('/conta/sair-de-todos', { metodo: 'POST' });
            await sair({ semChamar: true });
            navegar('/entrar', { replace: true });
          })}>Sair de todos</Botao>
        </div>
      </Dialogo>
    </>
  );
}

function SeusDados() {
  const [estado, executar] = useEnvio();
  return (
    <>
      <div className="cfg-linha">
        <p className="cfg-valor-secundario">Um arquivo JSON com seu cadastro, seus aparelhos e todas as suas conversas.</p>
        <Botao variante="secundario" carregando={estado.enviando} onClick={() => executar(() => baixarArquivo('/conta/exportar', 'belnomy-meus-dados.json'))}>Baixar meus dados</Botao>
      </div>
      <Retorno estado={estado} />
    </>
  );
}

function ExcluirConta() {
  const { sair } = useSessao();
  const navegar = useNavigate();
  const [aberto, setAberto] = useState(false);
  const [senha, setSenha] = useState('');
  const [estado, executar] = useEnvio();
  return (
    <>
      <div className="cfg-linha">
        <p className="cfg-valor-secundario">Apaga sua conta e todas as suas conversas. Não dá para desfazer.</p>
        <Botao variante="perigo" onClick={() => setAberto(true)}>Excluir conta</Botao>
      </div>
      <Dialogo aberto={aberto} titulo="Excluir sua conta?" aoFechar={() => { setAberto(false); setSenha(''); }}>
        <form noValidate onSubmit={(e) => {
          e.preventDefault();
          executar(async () => {
            await api('/conta', { metodo: 'DELETE', corpo: { senha } });
            await sair({ semChamar: true });
            navegar('/entrar', { replace: true });
          });
        }}>
          <p className="dialogo-texto">Seu cadastro, suas conversas e seus aparelhos serão apagados na hora. Para confirmar, digite sua senha.</p>
          <Campo rotulo="Senha" tipo="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} erro={estado.erros.senha} autoFocus />
          <Retorno estado={estado} />
          <div className="dialogo-acoes">
            <Botao variante="secundario" type="button" onClick={() => { setAberto(false); setSenha(''); }}>Cancelar</Botao>
            <Botao variante="perigo" type="submit" carregando={estado.enviando} disabled={!senha}>Excluir definitivamente</Botao>
          </div>
        </form>
      </Dialogo>
    </>
  );
}

// Página de configurações da conta.
export default function Configuracoes() {
  const { usuario } = useSessao();
  useEffect(() => { document.title = 'Configurações | Belnomy'; }, []);
  return (
    <main className="cfg">
      <div className="cfg-coluna">
        <h1 className="cfg-titulo">Configurações</h1>
        <p className="cfg-subtitulo">Conta criada em {dataCurta(usuario.criadoEm)}</p>

        <Secao titulo="Perfil" descricao="Como o Belnomy chama você."><Perfil /></Secao>
        <Secao titulo="E-mail" descricao="Usado para entrar, recuperar a senha e receber avisos de segurança."><Email /></Secao>
        <Secao titulo="Senha"><Senha /></Secao>
        <Secao titulo="Aparelhos conectados" descricao="Navegadores e aparelhos que já entraram na sua conta."><Aparelhos /></Secao>
        <Secao titulo="Seus dados" descricao={<>Saiba como cuidamos deles na <Link to="/privacidade">Política de privacidade</Link>.</>}><SeusDados /></Secao>
        <Secao titulo="Excluir conta"><ExcluirConta /></Secao>
      </div>
    </main>
  );
}
