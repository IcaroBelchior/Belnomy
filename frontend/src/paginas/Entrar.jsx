import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import LayoutAuth from '../componentes/LayoutAuth';
import Campo from '../componentes/Campo';
import Botao from '../componentes/Botao';
import { useSessao } from '../contexto/Sessao';
import { api } from '../api';

export default function Entrar() {
  const { entrar } = useSessao();
  const navegar = useNavigate();
  const local = useLocation();
  const [email, setEmail] = useState(local.state?.email || '');
  const [senha, setSenha] = useState('');
  const [erros, setErros] = useState({});
  const [erroGeral, setErroGeral] = useState('');
  const [naoVerificado, setNaoVerificado] = useState(false);
  const [reenvio, setReenvio] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e) {
    e.preventDefault();
    const novos = {};
    if (!email.trim()) novos.email = 'Informe seu e-mail.';
    if (!senha) novos.senha = 'Informe sua senha.';
    setErros(novos);
    setErroGeral('');
    setNaoVerificado(false);
    if (Object.keys(novos).length) return;

    setEnviando(true);
    try {
      await entrar(email.trim(), senha);
      navegar(local.state?.voltarPara || '/', { replace: true });
    } catch (err) {
      if (err.codigo === 'EMAIL_NAO_VERIFICADO') setNaoVerificado(true);
      else setErroGeral(err.message);
    } finally {
      setEnviando(false);
    }
  }

  async function reenviar() {
    setReenvio('enviando');
    await api('/auth/reenviar-confirmacao', { metodo: 'POST', corpo: { email: email.trim() } }).catch(() => {});
    setReenvio('enviado');
  }

  return (
    <LayoutAuth tituloPagina="Entrar" titulo="Entrar no Belnomy">
      <form className="auth-form" onSubmit={enviar} noValidate>
        {erroGeral && <div className="aviso aviso-erro" role="alert">{erroGeral}</div>}
        {naoVerificado && (
          <div className="aviso aviso-info" role="alert">
            Sua conta ainda não foi confirmada. Abra o e-mail que enviamos e clique em "Confirmar meu e-mail".{' '}
            <button type="button" className="aviso-botao" onClick={reenviar} disabled={reenvio !== ''}>
              {reenvio === 'enviado' ? 'Enviamos um novo link.' : reenvio === 'enviando' ? 'Enviando…' : 'Reenviar o e-mail'}
            </button>
          </div>
        )}
        <Campo rotulo="E-mail" tipo="email" autoComplete="email" placeholder="seu@email.com" value={email} onChange={(e) => setEmail(e.target.value)} erro={erros.email} autoFocus />
        <Campo
          rotulo="Senha" tipo="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} erro={erros.senha}
          acao={<Link to="/esqueci-senha" state={{ email }}>Esqueci minha senha</Link>}
        />
        <Botao type="submit" carregando={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</Botao>
      </form>
      <p className="auth-rodape-form">Ainda não tem conta? <Link to="/cadastro">Criar conta</Link></p>
    </LayoutAuth>
  );
}
