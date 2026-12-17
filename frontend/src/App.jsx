import { Route, Routes } from 'react-router-dom';
import { RotaProtegida, RotaVisitante } from './contexto/Sessao';
import LayoutApp from './componentes/LayoutApp';
import Entrar from './paginas/Entrar';
import Cadastro from './paginas/Cadastro';
import VerifiqueEmail from './paginas/VerifiqueEmail';
import EsqueciSenha from './paginas/EsqueciSenha';
import Chat from './paginas/Chat';
import Configuracoes from './paginas/Configuracoes';
import Revisao from './paginas/Revisao';
import Termos from './paginas/Termos';
import Privacidade from './paginas/Privacidade';
import NaoEncontrada from './paginas/NaoEncontrada';

export default function App() {
  return (
    <Routes>
      <Route element={<RotaProtegida><LayoutApp /></RotaProtegida>}>
        <Route path="/" element={<Chat />} />
        <Route path="/c/:id" element={<Chat />} />
        <Route path="/configuracoes" element={<Configuracoes />} />
        <Route path="/revisao" element={<Revisao />} />
        <Route path="/revisao/:id" element={<Revisao />} />
      </Route>
      <Route path="/entrar" element={<RotaVisitante><Entrar /></RotaVisitante>} />
      <Route path="/cadastro" element={<RotaVisitante><Cadastro /></RotaVisitante>} />
      <Route path="/verifique-email" element={<VerifiqueEmail />} />
      <Route path="/esqueci-senha" element={<EsqueciSenha />} />
      <Route path="/termos" element={<Termos />} />
      <Route path="/privacidade" element={<Privacidade />} />
      <Route path="*" element={<NaoEncontrada />} />
    </Routes>
  );
}
