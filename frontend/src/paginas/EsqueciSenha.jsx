import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import LayoutAuth from '../componentes/LayoutAuth';
import Campo from '../componentes/Campo';
import Botao from '../componentes/Botao';
import { api } from '../api';

export default function EsqueciSenha() {
  const { state } = useLocation();
  const [email, setEmail] = useState(state?.email || '');
  const [erro, setErro] = useState('');
  const [erroGeral, setErroGeral] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e) {
    e.preventDefault();
    setErroGeral('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setErro('Informe um e-mail válido.');
    setErro('');
    setEnviando(true);
    try {
      await api('/auth/esqueci-senha', { metodo: 'POST', corpo: { email: email.trim() } });
      setEnviado(true);
    } catch (err) {
      setErroGeral(err.message);
    } finally {
      setEnviando(false);
    }
  }

  if (enviado) {
    return (
      <LayoutAuth tituloPagina="Confira seu e-mail" titulo="Confira seu e-mail">
        <p className="auth-subtitulo">
          Se existir uma conta com <span className="email-destaque">{email.trim()}</span>, enviamos um link para criar uma nova senha. O link vale por 1 hora.
        </p>
        <p className="auth-rodape-form"><Link to="/entrar" state={{ email: email.trim() }}>Voltar para entrar</Link></p>
      </LayoutAuth>
    );
  }

  return (
    <LayoutAuth tituloPagina="Esqueci minha senha" titulo="Redefinir senha" subtitulo="Informe o e-mail da conta. Enviaremos um link para você criar uma senha nova.">
      <form className="auth-form" onSubmit={enviar} noValidate>
        {erroGeral && <div className="aviso aviso-erro" role="alert">{erroGeral}</div>}
        <Campo rotulo="E-mail" tipo="email" autoComplete="email" placeholder="seu@email.com" value={email} onChange={(e) => setEmail(e.target.value)} erro={erro} autoFocus />
        <Botao type="submit" carregando={enviando}>{enviando ? 'Enviando…' : 'Enviar link'}</Botao>
      </form>
      <p className="auth-rodape-form">Lembrou a senha? <Link to="/entrar">Entrar</Link></p>
    </LayoutAuth>
  );
}
