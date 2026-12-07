import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import LayoutAuth from '../componentes/LayoutAuth';
import Botao from '../componentes/Botao';
import { api } from '../api';

const ESPERA_SEGUNDOS = 60;

export default function VerifiqueEmail() {
  const { state } = useLocation();
  const [espera, setEspera] = useState(state?.falhaEnvio ? 0 : ESPERA_SEGUNDOS);
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState(state?.falhaEnvio ? 'Não conseguimos enviar o e-mail agora. Tente reenviar.' : '');

  useEffect(() => {
    if (espera <= 0) return undefined;
    const t = setTimeout(() => setEspera(espera - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  if (!state?.email) return <Navigate to="/entrar" replace />;

  async function reenviar() {
    setEnviando(true);
    try {
      await api('/auth/reenviar-confirmacao', { metodo: 'POST', corpo: { email: state.email } });
      setMensagem('Enviamos um novo link. Confira também a caixa de spam.');
    } catch (err) {
      setMensagem(err.message);
    } finally {
      setEnviando(false);
      setEspera(ESPERA_SEGUNDOS);
    }
  }

  return (
    <LayoutAuth tituloPagina="Confira seu e-mail" titulo="Confira seu e-mail">
      <p className="auth-subtitulo">
        Enviamos um link de confirmação para <span className="email-destaque">{state.email}</span>. Abra o e-mail e clique em "Confirmar meu e-mail" para ativar sua conta.
      </p>
      <div className="auth-form">
        {mensagem && <div className="aviso aviso-info" role="status">{mensagem}</div>}
        <Botao variante="secundario" onClick={reenviar} carregando={enviando} disabled={espera > 0}>
          {espera > 0 ? `Reenviar e-mail em ${espera} s` : 'Reenviar e-mail'}
        </Botao>
      </div>
      <p className="auth-rodape-form">Já confirmou? <Link to="/entrar" state={{ email: state.email }}>Entrar</Link></p>
    </LayoutAuth>
  );
}
