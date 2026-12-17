import { Link } from 'react-router-dom';
import LayoutDocumento from '../componentes/LayoutDocumento';
import { EMAIL_CONTATO, RESPONSAVEL } from '../config/contato';

export default function Privacidade() {
  return (
    <LayoutDocumento
      titulo="Política de privacidade"
      resumo="Coletamos só o necessário para sua conta funcionar com segurança. Não vendemos seus dados, não mostramos anúncios e não enviamos suas conversas para empresas de inteligência artificial."
    >
      <h2>1. Quem cuida dos seus dados</h2>
      <p>
        O controlador dos dados, nos termos da Lei Geral de Proteção de Dados (Lei nº 13.709/2018), é {RESPONSAVEL}, responsável
        pelo Belnomy. Para qualquer assunto sobre privacidade, escreva para{' '}
        <a href={`mailto:${EMAIL_CONTATO}`}>{EMAIL_CONTATO}</a>.
      </p>

      <h2>2. Quais dados coletamos</h2>
      <h3>Dados da conta</h3>
      <ul>
        <li><strong>Nome e e-mail</strong>, informados no cadastro.</li>
        <li>
          <strong>Senha</strong>, guardada apenas em forma cifrada (hash bcrypt). Ninguém, nem a equipe do Belnomy, consegue ver a
          sua senha.
        </li>
        <li>Datas de criação e de atualização da conta e a confirmação do e-mail.</li>
      </ul>
      <h3>Conversas</h3>
      <ul>
        <li>As perguntas que você envia e as respostas geradas, organizadas por conversa, para você poder voltar a elas depois.</li>
      </ul>
      <h3>Dados de segurança</h3>
      <ul>
        <li>
          Os aparelhos usados para entrar na conta: o tipo de navegador e de sistema (por exemplo, "Chrome no Windows") e as datas
          do primeiro e do último acesso. Guardamos no máximo os 20 aparelhos mais recentes.
        </li>
        <li>
          O endereço IP do acesso, usado apenas no momento do login para montar o aviso de acesso por aparelho novo. Ele aparece
          nesse e-mail, mas não é gravado na nossa base.
        </li>
      </ul>
      <h3>O que não coletamos</h3>
      <ul>
        <li>Não usamos cookies de publicidade nem ferramentas de rastreamento de terceiros.</li>
        <li>Não pedimos CPF, telefone, endereço ou dados de pagamento.</li>
        <li>Não coletamos sua localização.</li>
      </ul>

      <h2>3. Para que usamos e com qual base legal</h2>
      <table className="doc-tabela">
        <thead>
          <tr><th>Finalidade</th><th>Dados usados</th><th>Base legal (LGPD, art. 7º)</th></tr>
        </thead>
        <tbody>
          <tr><td>Criar e manter sua conta</td><td>Nome, e-mail, senha</td><td>Execução de contrato (inciso V)</td></tr>
          <tr><td>Responder suas perguntas e guardar o histórico</td><td>Conversas</td><td>Execução de contrato (inciso V)</td></tr>
          <tr><td>Confirmar o e-mail e recuperar a senha</td><td>E-mail</td><td>Execução de contrato (inciso V)</td></tr>
          <tr><td>Avisar sobre acessos novos e proteger a conta</td><td>Aparelhos, IP no momento do login</td><td>Legítimo interesse (inciso IX)</td></tr>
          <tr><td>Cumprir obrigações legais</td><td>Os necessários em cada caso</td><td>Obrigação legal (inciso II)</td></tr>
        </tbody>
      </table>

      <h2>4. A inteligência artificial e as suas conversas</h2>
      <p>
        O modelo de inteligência artificial do Belnomy roda na infraestrutura do próprio serviço. Suas perguntas
        <strong> não são enviadas para empresas de IA</strong> como OpenAI, Google ou Anthropic, e{' '}
        <strong>não são usadas para treinar modelos</strong>.
      </p>
      <p>
        Pedimos que você não inclua dados que identifiquem pacientes reais nas perguntas (veja os{' '}
        <Link to="/termos">Termos de uso</Link>). Se algum dado assim for enviado por engano, você pode apagar a conversa ou a conta
        a qualquer momento.
      </p>
      <p>
        Você pode avaliar cada resposta com um polegar para cima ou para baixo e um comentário opcional. As análises de casos
        clínicos e essas avaliações podem ser revisadas por um(a) enfermeiro(a) revisor(a) do Belnomy, <strong>sem o seu nome
        ou e-mail</strong>, para corrigir a IA. Um caso revisado pode passar a servir de exemplo de raciocínio para a IA em casos
        parecidos; o modelo em si não é treinado com ele. Se você apagar a conversa, as suas avaliações dela são apagadas; um caso
        que já tenha sido revisado continua guardado, sem identificação, como exemplo.
      </p>

      <h2>5. Com quem compartilhamos</h2>
      <p>Não vendemos nem alugamos seus dados. Eles só são compartilhados com:</p>
      <ul>
        <li>
          <strong>Prestadores que fazem o serviço funcionar</strong>, como a hospedagem dos servidores e o envio de e-mails. Eles
          tratam os dados apenas em nosso nome e para essas finalidades.
        </li>
        <li><strong>Autoridades</strong>, quando houver ordem judicial ou obrigação legal.</li>
      </ul>

      <h2>6. Cookies</h2>
      <p>O Belnomy usa apenas dois cookies, ambos necessários para o funcionamento e a segurança da conta:</p>
      <table className="doc-tabela">
        <thead>
          <tr><th>Cookie</th><th>Para que serve</th><th>Duração</th></tr>
        </thead>
        <tbody>
          <tr><td><code>belnomy_sessao</code></td><td>Mantém você conectado depois do login.</td><td>7 dias, ou até você sair</td></tr>
          <tr><td><code>belnomy_dispositivo</code></td><td>Reconhece um aparelho já usado, para avisar só sobre acessos novos.</td><td>1 ano</td></tr>
        </tbody>
      </table>
      <p>Os dois são protegidos contra leitura por scripts da página e não servem para publicidade ou rastreamento.</p>

      <h2>7. Por quanto tempo guardamos</h2>
      <ul>
        <li>Os dados da conta e as conversas ficam guardados enquanto a conta existir.</li>
        <li>Links de confirmação e de redefinição de senha expiram em 24 horas e 1 hora, respectivamente, e só funcionam uma vez.</li>
        <li>
          Ao excluir a conta, seus dados de cadastro, conversas, aparelhos e links pendentes são apagados da base na mesma hora,
          salvo o que a lei obrigar a manter.
        </li>
      </ul>

      <h2>8. Como protegemos</h2>
      <ul>
        <li>Senhas guardadas com bcrypt, um algoritmo feito para resistir a tentativas de descoberta.</li>
        <li>Links enviados por e-mail guardados apenas em forma cifrada.</li>
        <li>Conexão criptografada (HTTPS) no ambiente publicado.</li>
        <li>Limite de tentativas de login e avisos por e-mail quando a senha, o e-mail ou o aparelho de acesso mudam.</li>
      </ul>
      <p>Nenhum sistema é totalmente imune a falhas. Se houver um incidente que possa afetar você, avisaremos.</p>

      <h2>9. Seus direitos</h2>
      <p>A LGPD (art. 18) garante a você o direito de:</p>
      <ul>
        <li>saber se tratamos seus dados e acessá-los;</li>
        <li>corrigir dados incompletos ou desatualizados;</li>
        <li>receber uma cópia dos seus dados em formato aberto (portabilidade);</li>
        <li>excluir seus dados e a sua conta;</li>
        <li>saber com quem os dados foram compartilhados;</li>
        <li>se opor a um tratamento feito com base no legítimo interesse.</li>
      </ul>
      <p>
        Nas configurações da conta você pode alterar nome, e-mail e senha, baixar todos os seus dados e excluir a conta sem
        precisar falar com ninguém. Para os demais pedidos, escreva para <a href={`mailto:${EMAIL_CONTATO}`}>{EMAIL_CONTATO}</a>. Você
        também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).
      </p>

      <h2>10. Menores de idade</h2>
      <p>
        O Belnomy é destinado a maiores de 18 anos. Se soubermos que uma conta pertence a alguém menor de idade, ela será excluída.
      </p>

      <h2>11. Mudanças nesta política</h2>
      <p>
        Podemos atualizar esta política quando o serviço mudar. A data no topo mostra a versão em vigor, e mudanças importantes
        serão avisadas por e-mail ou dentro do aplicativo.
      </p>
    </LayoutDocumento>
  );
}
