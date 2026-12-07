import { Link } from 'react-router-dom';
import LayoutDocumento from '../componentes/LayoutDocumento';
import { EMAIL_CONTATO, RESPONSAVEL } from '../config/contato';

export default function Termos() {
  return (
    <LayoutDocumento
      titulo="Termos de uso"
      resumo="O Belnomy é uma ferramenta de estudo. Ele ajuda a entender diagnósticos, resultados e intervenções de enfermagem, mas não substitui o julgamento clínico de um profissional. Ao criar uma conta, você concorda com as regras abaixo."
    >
      <h2>1. O que é o Belnomy</h2>
      <p>
        O Belnomy é um aplicativo web gratuito em que estudantes de enfermagem fazem perguntas em linguagem comum, inclusive
        descrevendo casos clínicos, e recebem respostas de uma inteligência artificial baseadas em uma base própria construída a
        partir da NANDA‑I 2024–2026, da NIC (7ª edição) e da NOC (6ª edição).
      </p>
      <p>
        O Belnomy foi desenvolvido como Trabalho de Conclusão de Curso por {RESPONSAVEL}, que é o responsável pelo serviço.
      </p>

      <h2>2. Quem pode usar</h2>
      <ul>
        <li>O serviço é destinado a pessoas com 18 anos ou mais.</li>
        <li>Cada conta é pessoal. Não compartilhe sua senha e avise-nos se suspeitar de acesso indevido.</li>
        <li>Informe um nome e um e-mail verdadeiros. O e-mail é usado para confirmar a conta, recuperar a senha e enviar avisos de segurança.</li>
      </ul>

      <h2>3. Uso para estudo, não para decisão clínica</h2>
      <p>
        As respostas do Belnomy servem para estudo e revisão. Elas <strong>não são orientação clínica</strong> e não devem ser a base
        única para decisões sobre o cuidado de pacientes reais. A avaliação, o diagnóstico de enfermagem e a escolha das intervenções
        cabem ao enfermeiro responsável, de acordo com a legislação profissional e os protocolos da instituição.
      </p>

      <h2>4. Casos clínicos e dados de pacientes</h2>
      <p>
        Você pode descrever casos para estudar, mas <strong>não inclua dados que identifiquem pessoas reais</strong>: nome, iniciais,
        documentos, número de prontuário, endereço, fotos, datas exatas ou qualquer combinação de informações que permita
        reconhecer o paciente. Use casos fictícios ou anonimizados. Você é responsável pelo conteúdo que envia.
      </p>

      <h2>5. Respostas da inteligência artificial</h2>
      <ul>
        <li>As respostas são geradas automaticamente e podem conter erros, mesmo usando a base como referência.</li>
        <li>Sempre que possível, confira as informações nas publicações oficiais da NANDA‑I, da NIC e da NOC.</li>
        <li>O Belnomy mostra os códigos e títulos de onde cada resposta veio para facilitar essa conferência.</li>
      </ul>

      <h2>6. O que não é permitido</h2>
      <ul>
        <li>Usar o serviço para fins ilegais ou para enviar conteúdo ofensivo, discriminatório ou que viole direitos de terceiros.</li>
        <li>Tentar acessar contas de outras pessoas, burlar a segurança ou sobrecarregar o serviço de propósito.</li>
        <li>Copiar a base em massa por meio de programas automáticos.</li>
      </ul>

      <h2>7. Propriedade intelectual</h2>
      <p>
        NANDA‑I é marca da NANDA International, Inc. A NIC e a NOC são publicadas pela Elsevier. O Belnomy não tem vínculo com
        essas organizações e não é endossado por elas. As classificações são citadas para fins educacionais, e os direitos sobre
        elas pertencem aos seus titulares.
      </p>
      <p>O nome, a marca e o código do Belnomy pertencem ao seu responsável.</p>

      <h2>8. Disponibilidade</h2>
      <p>
        Por ser um projeto acadêmico e gratuito, o Belnomy pode ficar fora do ar para manutenção, mudar de funcionamento ou ser
        encerrado. Faremos o possível para avisar com antecedência e permitir que você baixe seus dados antes de qualquer
        encerramento.
      </p>

      <h2>9. Encerramento da conta</h2>
      <p>
        Você pode excluir sua conta a qualquer momento nas configurações. Isso apaga seus dados de cadastro e todas as suas
        conversas. Contas que descumprirem estes termos podem ser suspensas ou excluídas.
      </p>

      <h2>10. Responsabilidade</h2>
      <p>
        O Belnomy é oferecido como está, para apoio ao estudo. Não nos responsabilizamos por decisões tomadas com base apenas nas
        respostas da ferramenta, nem por danos causados pelo uso em desacordo com estes termos, nos limites permitidos pela lei.
      </p>

      <h2>11. Mudanças nestes termos</h2>
      <p>
        Podemos atualizar estes termos. A data no topo da página mostra a versão em vigor. Mudanças importantes serão avisadas por
        e-mail ou dentro do aplicativo.
      </p>

      <h2>12. Lei aplicável</h2>
      <p>
        Estes termos seguem a legislação brasileira, incluindo o Código de Defesa do Consumidor, o Marco Civil da Internet e a Lei
        Geral de Proteção de Dados (LGPD). Fica eleito o foro do domicílio do usuário.
      </p>

      <h2>13. Contato</h2>
      <p>
        Dúvidas sobre estes termos podem ser enviadas para <a href={`mailto:${EMAIL_CONTATO}`}>{EMAIL_CONTATO}</a>. Para saber como
        tratamos seus dados, leia a <Link to="/privacidade">Política de privacidade</Link>.
      </p>
    </LayoutDocumento>
  );
}
