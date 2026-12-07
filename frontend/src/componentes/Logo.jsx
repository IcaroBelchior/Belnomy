import { Link } from 'react-router-dom';
import { CENTRO_MARCA, TRACOS_MARCA } from './marca-paths';

// Símbolo do Belnomy (elo contínuo).
export function Marca({ className, tamanho, cor = 'var(--destaque)' }) {
  return (
    <svg className={className} width={tamanho} height={tamanho} viewBox="0 0 64 64" fill={cor} aria-hidden="true">
      {TRACOS_MARCA.map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}

// Símbolo animado enquanto a IA pensa: uma luz percorre o traço do nó.
export function MarcaPensando({ className = '', tamanho }) {
  return (
    <svg className={`marca-pensando ${className}`} width={tamanho} height={tamanho} viewBox="0 0 64 64" role="img" aria-label="Pensando">
      <g className="marca-pensando-base">{TRACOS_MARCA.map((d, i) => <path key={i} d={d} />)}</g>
      <path className="marca-pensando-luz" d={CENTRO_MARCA} pathLength="100" />
    </svg>
  );
}

// Símbolo com o nome ao lado, levando para a página inicial.
export function Logo({ tamanho = 26 }) {
  return (
    <Link to="/" aria-label="Belnomy, página inicial" style={{ display: 'inline-flex', alignItems: 'center', gap: tamanho * 0.34, textDecoration: 'none' }}>
      <Marca tamanho={tamanho} />
      <span style={{ fontFamily: 'var(--fonte-titulo)', fontWeight: 500, fontSize: tamanho * 0.86, color: 'var(--titulo)', letterSpacing: '-0.2px' }}>
        Belnomy
      </span>
    </Link>
  );
}
