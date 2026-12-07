import { useEffect, useRef, useState } from 'react';
import { IconeEnviar, IconeParar } from './Icones';

const LIMITE = 8000;
const toqueGrosso = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

// Caixa de mensagem que cresce com o texto; Enter envia e Shift+Enter quebra a linha.
export default function Compositor({ aoEnviar, aoParar, gerando, bloqueado, autoFoco }) {
  const [texto, setTexto] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    const t = ref.current;
    t.style.height = 'auto';
    t.style.height = `${Math.min(t.scrollHeight, 240)}px`;
  }, [texto]);

  useEffect(() => {
    if (autoFoco && !toqueGrosso) ref.current.focus();
  }, [autoFoco]);

  const podeEnviar = texto.trim().length > 0 && texto.length <= LIMITE && !gerando && !bloqueado;

  function enviar() {
    if (!podeEnviar) return;
    aoEnviar(texto.trim());
    setTexto('');
  }

  return (
    <form className="compositor" onSubmit={(e) => { e.preventDefault(); enviar(); }}>
      <label htmlFor="mensagem" className="visualmente-oculto">Mensagem</label>
      <textarea
        id="mensagem"
        ref={ref}
        rows={1}
        value={texto}
        placeholder="Descreva um caso clínico ou faça uma pergunta"
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !toqueGrosso && !e.nativeEvent.isComposing) {
            e.preventDefault();
            enviar();
          }
        }}
      />
      <div className="compositor-rodape">
        <span className={`compositor-contador${texto.length > LIMITE ? ' compositor-contador-erro' : ''}`}>
          {texto.length > LIMITE - 1000 ? `${texto.length.toLocaleString('pt-BR')} de ${LIMITE.toLocaleString('pt-BR')} caracteres` : ''}
        </span>
        {gerando ? (
          <button type="button" className="compositor-botao" onClick={aoParar} aria-label="Parar a resposta"><IconeParar /></button>
        ) : (
          <button type="submit" className="compositor-botao" disabled={!podeEnviar} aria-label="Enviar mensagem"><IconeEnviar /></button>
        )}
      </div>
    </form>
  );
}
