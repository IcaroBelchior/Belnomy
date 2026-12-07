import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from '../api';

const ContextoSessao = createContext(null);

// Guarda o usuário logado e oferece entrar e sair para o resto do app.
export function ProvedorSessao({ children }) {
  const [usuario, setUsuario] = useState(null);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    api('/auth/eu')
      .then((d) => setUsuario(d.usuario))
      .catch(() => setUsuario(null))
      .finally(() => setCarregando(false));
  }, []);

  const entrar = useCallback(async (email, senha) => {
    const d = await api('/auth/login', { metodo: 'POST', corpo: { email, senha } });
    setUsuario(d.usuario);
    return d.usuario;
  }, []);

  const sair = useCallback(async ({ semChamar = false } = {}) => {
    if (!semChamar) await api('/auth/logout', { metodo: 'POST' }).catch(() => {});
    setUsuario(null);
  }, []);

  return <ContextoSessao.Provider value={{ usuario, setUsuario, carregando, entrar, sair }}>{children}</ContextoSessao.Provider>;
}

export const useSessao = () => useContext(ContextoSessao);

// Só mostra a página para quem está logado; os outros vão para a tela de entrar.
export function RotaProtegida({ children }) {
  const { usuario, carregando } = useSessao();
  const local = useLocation();
  if (carregando) return null;
  if (!usuario) return <Navigate to="/entrar" replace state={{ voltarPara: local.pathname }} />;
  return children;
}

// Só mostra a página para quem não está logado; quem já entrou vai direto para o app.
export function RotaVisitante({ children }) {
  const { usuario, carregando } = useSessao();
  if (carregando) return null;
  if (usuario) return <Navigate to="/" replace />;
  return children;
}
