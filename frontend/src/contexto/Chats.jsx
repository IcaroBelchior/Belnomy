import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../api';
import { useSessao } from './Sessao';

const ContextoChats = createContext(null);

// Guarda a lista de conversas da barra lateral e as ações sobre ela.
export function ProvedorChats({ children }) {
  const { sair } = useSessao();
  const [chats, setChats] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [gerandoId, setGerandoId] = useState(null);

  const tratarErro = useCallback((e) => {
    if (e.status === 401) sair({ semChamar: true });
    throw e;
  }, [sair]);

  const recarregar = useCallback(async () => {
    try {
      const d = await api('/chats');
      setChats(d.chats);
      setGerandoId(d.gerandoId || null);
    } catch (e) {
      if (e.status === 401) sair({ semChamar: true });
    } finally {
      setCarregando(false);
    }
  }, [sair]);

  useEffect(() => { recarregar(); }, [recarregar]);

  useEffect(() => {
    if (!gerandoId) return undefined;
    const t = setInterval(recarregar, 4000);
    return () => clearInterval(t);
  }, [gerandoId, recarregar]);

  const criar = useCallback(async () => {
    const d = await api('/chats', { metodo: 'POST' }).catch(tratarErro);
    setChats((lista) => [d.chat, ...lista]);
    return d.chat;
  }, [tratarErro]);

  const atualizarLocal = useCallback((id, mudancas) => {
    setChats((lista) => {
      const atual = lista.find((c) => c.id === id);
      if (!atual) return lista;
      const novo = { ...atual, ...mudancas };
      return mudancas.atualizadoEm ? [novo, ...lista.filter((c) => c.id !== id)] : lista.map((c) => (c.id === id ? novo : c));
    });
  }, []);

  const renomear = useCallback(async (id, titulo) => {
    const d = await api(`/chats/${id}`, { metodo: 'PATCH', corpo: { titulo } }).catch(tratarErro);
    atualizarLocal(id, { titulo: d.chat.titulo });
  }, [atualizarLocal, tratarErro]);

  const excluir = useCallback(async (id) => {
    await api(`/chats/${id}`, { metodo: 'DELETE' }).catch(tratarErro);
    setChats((lista) => lista.filter((c) => c.id !== id));
  }, [tratarErro]);

  return (
    <ContextoChats.Provider value={{ chats, carregando, recarregar, criar, renomear, excluir, atualizarLocal, gerandoId, setGerandoId }}>
      {children}
    </ContextoChats.Provider>
  );
}

export const useChats = () => useContext(ContextoChats);
