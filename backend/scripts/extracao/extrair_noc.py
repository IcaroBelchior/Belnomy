# Extrai os indicadores de cada resultado do PDF da NOC 6ª e grava backend/dados/noc-indicadores.json.
# Uso (na pasta backend):  python scripts/extracao/extrair_noc.py caminho/do/livro-noc.pdf
# Precisa do pdftotext (Poppler) no PATH.
import json, re, subprocess, sys
from collections import defaultdict
from pathlib import Path

CODIGO = re.compile(r'^\s*(\d{6})(\s+|$)')
ESCALA = re.compile(r'(\s+(1|2|3|4|5|NA|N/A|N)){3,}\s*$')
ESCALA_CORTADA = re.compile(r'(\s+1)(\s+2)?(\s+3)?(\s+4)?(\s+5)?(\s+NA)?\s*$')
ANCORAS = re.compile(r'\b(Gravemente|Substancialmente|Moderadamente|Levemente|Nenhum|Nenhuma|Nunca|Raramente|Algumas vezes|'
                     r'Frequentemente|Consistentemente|Extenso|Extensa|Limitado|Limitada|comprometido|demonstrado|'
                     r'Fortemente|Grave|Substancial|Moderado|Leve)\b')
FORA = re.compile(r'^\s*(Domínio\s*[–-]|CLASSIFICAÇÃO|GERAL DO|RESULTADO\b|Indicadores:|Definição:|\d+a edição)')
CORRECOES = {'225033': '220533'}  # erro de digitação no livro: vem logo depois do 220532, no NOC 2205
SAIDA = Path(__file__).resolve().parents[2] / 'dados' / 'noc-indicadores.json'


# Texto do PDF com o layout da página, para as colunas das tabelas de indicadores ficarem separadas.
def texto_do_pdf(pdf):
    return subprocess.run(['pdftotext', '-enc', 'UTF-8', '-layout', pdf, '-'], capture_output=True, check=True).stdout.decode('utf-8')


# Monta {codigo_noc: [{codigo, descricao}]}; cada indicador é um bloco entre linhas em branco e o código pode estar no meio dele.
def extrair(texto):
    blocos, atual = [], []
    for l in texto.replace('\x0c', '').split('\n'):
        if l.strip():
            atual.append(l)
        elif atual:
            blocos.append(atual)
            atual = []
    blocos.append(atual)
    por_noc, vistos = defaultdict(list), set()
    for b in blocos:
        itens, antes = [], []
        for l in b:
            if FORA.match(l):
                break
            if len(ANCORAS.findall(l)) >= 3:
                if itens:
                    break
                antes = []
                continue
            m = CODIGO.match(l)
            if m:
                itens.append([m.group(1), antes + [ESCALA_CORTADA.sub('', l[m.end():])]])
                antes = []
            elif itens:
                itens[-1][1].append(l)
            else:
                antes.append(l)
        for codigo, partes in itens:
            codigo = CORRECOES.get(codigo, codigo)
            if codigo not in vistos:
                vistos.add(codigo)
                por_noc[codigo[:4]].append({'codigo': codigo, 'descricao': juntar(partes)})
    return dict(por_noc)


# Junta as partes do texto: tira a escala (1 2 3 4 5 NA), espaços, a quebra com hífen e o campo "Especificar: ___".
def juntar(partes):
    texto = ''
    for p in (ESCALA.sub('', p).strip() for p in partes):
        if p:
            texto = texto + p if texto.endswith('-') else (texto + ' ' + p if texto else p)
    texto = re.sub(r'\s*Especificar[^_]*_{3,}\s*$', '', texto)
    return re.sub(r'\s+', ' ', texto).strip().rstrip('.')


if __name__ == '__main__':
    dados = extrair(texto_do_pdf(sys.argv[1]))
    SAIDA.parent.mkdir(exist_ok=True)
    conteudo = {'fonte': 'NOC – Classificação dos Resultados de Enfermagem, 6ª edição', 'resultados': dados}
    SAIDA.write_text(json.dumps(conteudo, ensure_ascii=False, indent=1), encoding='utf-8')
    total = sum(len(v) for v in dados.values())
    print(f'{len(dados)} NOC e {total} indicadores gravados em {SAIDA}')
