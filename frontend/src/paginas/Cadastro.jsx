import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import LayoutAuth from '../componentes/LayoutAuth';
import Campo from '../componentes/Campo';
import Botao from '../componentes/Botao';
import { api } from '../api';

// Confere os campos antes de enviar, com as mesmas regras do servidor.
function validar({ nome, email, senha }) {
  const erros = {};
  if (nome.trim().length < 2) erros.nome = 'Informe seu nome.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) erros.email = 'Informe um e-mail válido.';
  if (senha.length < 8) erros.senha = 'A senha precisa ter pelo menos 8 caracteres.';
  else if (!/[A-Za-zÀ-ÿ]/.test(senha) || !/\d/.test(senha)) erros.senha = 'A senha precisa ter letras e números.';
  return erros;
}

export default function Cadastro() {
  const navegar = useNavigate();
  const [dados, setDados] = useState({ nome: '', email: '', senha: '' });
  const [erros, setErros] = useState({});
  const [erroGeral, setErroGeral] = useState('');
  const [enviando, setEnviando] = useState(false);
  const mudar = (campo) => (e) => setDados({ ...dados, [campo]: e.target.value });

  async function enviar(e) {
    e.preventDefault();
    const novos = validar(dados);
    setErros(novos);
    setErroGeral('');
    if (Object.keys(novos).length) return;

    setEnviando(true);
    try {
      const r = await api('/auth/cadastro', { metodo: 'POST', corpo: { ...dados, nome: dados.nome.trim(), email: dados.email.trim() } });
      navegar('/verifique-email', { state: { email: dados.email.trim(), falhaEnvio: r.emailEnviado === false } });
    } catch (err) {
      if (Object.keys(err.campos).length) setErros(err.campos);
      else setErroGeral(err.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <LayoutAuth tituloPagina="Criar conta" titulo="Criar sua conta">
      <form className="auth-form" onSubmit={enviar} noValidate>
        {erroGeral && <div className="aviso aviso-erro" role="alert">{erroGeral}</div>}
        <Campo rotulo="Nome" autoComplete="name" placeholder="Como quer ser chamado" value={dados.nome} onChange={mudar('nome')} erro={erros.nome} autoFocus />
        <Campo rotulo="E-mail" tipo="email" autoComplete="email" placeholder="seu@email.com" value={dados.email} onChange={mudar('email')} erro={erros.email} />
        <Campo rotulo="Senha" tipo="password" autoComplete="new-password" value={dados.senha} onChange={mudar('senha')} erro={erros.senha} dica="Pelo menos 8 caracteres, com letras e números." />
        <Botao type="submit" carregando={enviando}>{enviando ? 'Criando conta…' : 'Criar conta'}</Botao>
        <p className="auth-legal">
          Ao criar a conta, você concorda com os <Link to="/termos">Termos de uso</Link> e a <Link to="/privacidade">Política de privacidade</Link>.
        </p>
      </form>
      <p className="auth-rodape-form">Já tem conta? <Link to="/entrar">Entrar</Link></p>
    </LayoutAuth>
  );
}
