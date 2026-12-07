// Painel das telas de entrada: um verbete real da base, no formato em que as respostas citam a fonte.
export default function Vitrine() {
  return (
    <aside className="verbete" aria-label="Exemplo de diagnóstico da base do Belnomy">
      <div className="verbete-corpo">
        <p className="verbete-local">NANDA‑I, domínio 3, classe 4: função respiratória</p>
        <p className="verbete-codigo">00030</p>
        <h2 className="verbete-titulo">Troca de gases prejudicada</h2>
        <p className="verbete-definicao">Excesso ou inadequação na oxigenação e/ou na eliminação de dióxido de carbono.</p>

        <div className="verbete-ligacoes">
          <div>
            <h3 className="verbete-grupo">Resultados NOC</h3>
            <ul>
              <li><span>0402</span>Estado respiratório: troca gasosa</li>
              <li><span>0415</span>Estado respiratório</li>
            </ul>
          </div>
          <div>
            <h3 className="verbete-grupo">Intervenções NIC</h3>
            <ul>
              <li><span>3320</span>Oxigenoterapia</li>
              <li><span>3350</span>Monitoração respiratória</li>
            </ul>
          </div>
        </div>
      </div>
      <p className="verbete-nota">Toda resposta do Belnomy mostra de qual diagnóstico, resultado e intervenção ela veio.</p>
    </aside>
  );
}
