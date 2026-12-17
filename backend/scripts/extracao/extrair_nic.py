# Extrai as atividades de cada intervenção do PDF da NIC 7ª e grava backend/dados/nic-atividades.json.
# Uso (na pasta backend):  python scripts/extracao/extrair_nic.py caminho/do/livro-nic.pdf
# Precisa do pdftotext (Poppler) no PATH.
import json, re, subprocess, sys
from pathlib import Path

EDICAO = re.compile(r'^\d+\s*[aª]\s*edição\b')
CABECALHO = {'Atividades:', 'Atividade:', 'Atividades'}
INDICE = re.compile(r'^\s{4,}\d{1,2}(\s+\d{1,2})*\s*$')
VERBO = re.compile(r'^[A-ZÀ-Ú][a-zà-úç]+(ar|er|ir|or)(-se|-lo|-la|-los|-las)?\b')
FORMULA = re.compile(r'[A-Za-z]*[A-Z][a-z]?(?=[\s),.;:])')
SAIDA = Path(__file__).resolve().parents[2] / 'dados' / 'nic-atividades.json'


# Texto do PDF com o layout da página, para as linhas justificadas não virem picadas.
def texto_do_pdf(pdf):
    return subprocess.run(['pdftotext', '-enc', 'UTF-8', '-layout', pdf, '-'], capture_output=True, check=True).stdout.decode('utf-8')


# Linhas sem espaços de justificação e com os índices (O2, CO2) de volta na fórmula da linha de cima.
def linhas_limpas(texto):
    linhas = []
    for l in texto.replace('\x0c', '\n').split('\n'):
        if INDICE.match(l) and linhas:
            k = len(linhas) - 1
            while k >= 0 and not linhas[k].strip():
                k -= 1
            acima = linhas[k]
            for m in reversed(list(re.finditer(r'\d{1,2}', l))):
                pos = encaixe(acima, m.start())
                if pos is not None:
                    acima = acima[:pos] + m.group() + acima[pos:]
            linhas[k] = acima
            continue
        linhas.append(l)
    return [re.sub(r'\s+', ' ', l).strip() for l in linhas]


# Posição logo depois da fórmula (SaO, CO, PaO...) mais perto da coluna do índice.
def encaixe(linha, coluna):
    melhor = None
    for m in FORMULA.finditer(linha):
        d = abs(m.end() - coluna)
        if d <= 8 and (melhor is None or d < melhor[0]):
            melhor = (d, m.end())
    return melhor[1] if melhor else None


# Monta {codigo: {titulo, atividades}}: cada NIC tem título, código, definição e a lista de atividades até a linha de edição.
def extrair(linhas):
    defs = [i for i, l in enumerate(linhas) if l.startswith(('Definição:', 'Descrição:'))]
    saida = {}
    for n, i in enumerate(defs):
        j = anterior(linhas, i)
        if j is None or not re.fullmatch(r'\d{4}', linhas[j]):
            continue
        titulo, k = [], anterior(linhas, j)
        while k is not None and linhas[k] and not EDICAO.match(linhas[k]) and not linhas[k].startswith('•') \
                and len(linhas[k]) > 1 and len(titulo) < 4:
            titulo.insert(0, linhas[k])
            if k == 0 or not linhas[k - 1]:
                break
            k -= 1
        bloco = linhas[i:defs[n + 1] if n + 1 < len(defs) else len(linhas)]
        a = next((x for x, l in enumerate(bloco) if l in CABECALHO), None)
        if a is None:
            continue
        corpo = []
        for l in bloco[a + 1:]:
            if EDICAO.match(l):
                break
            corpo.append(l)
        saida[linhas[j]] = {'titulo': ' '.join(titulo), 'atividades': juntar(corpo)}
    return saida


# Índice da linha não vazia anterior.
def anterior(linhas, i):
    j = i - 1
    while j >= 0 and not linhas[j]:
        j -= 1
    return j if j >= 0 else None


# Junta as linhas em atividades; o "•" que caiu sozinho ou na linha seguinte volta para a linha onde a atividade começa.
def juntar(corpo):
    corpo = [l for l in corpo if l]
    for x, l in enumerate(corpo):
        volta = x > 0 and not corpo[x - 1].startswith('•') and re.match(r'^[A-ZÀ-Ú]', corpo[x - 1])
        if l == '•':
            if volta:
                corpo[x - 1] = '• ' + corpo[x - 1]
            elif x + 1 < len(corpo):
                corpo[x + 1] = '• ' + corpo[x + 1].lstrip('• ')
            corpo[x] = ''
        elif l.startswith('• ') and volta and (re.match(r'^• [a-zà-ú(0-9]', l) or (VERBO.match(corpo[x - 1]) and not VERBO.match(l[2:]))):
            corpo[x - 1] = '• ' + corpo[x - 1]
            corpo[x] = l[2:]
    corpo = [l for l in corpo if l]
    if corpo and not corpo[0].startswith('•'):
        corpo[0] = '• ' + corpo[0]
    atividades = []
    for l in corpo:
        if l.startswith('•'):
            atividades.append(l.lstrip('•').strip())
        elif atividades:
            atividades[-1] += ('' if re.search(r'\w-$', atividades[-1]) else ' ') + l
    return [limpar(a) for a in atividades if a.strip()]


# Espaços, vírgula dobrada e ponto final.
def limpar(t):
    t = re.sub(r'\s+', ' ', t).strip().replace(',,', ',')
    t = re.sub(r'\s+([,;)])', r'\1', t)
    return t[:-1] if t.endswith('.') and not t.endswith('..') else t


if __name__ == '__main__':
    dados = extrair(linhas_limpas(texto_do_pdf(sys.argv[1])))
    SAIDA.parent.mkdir(exist_ok=True)
    conteudo = {'fonte': 'NIC – Classificação das Intervenções de Enfermagem, 7ª edição', 'intervencoes': dados}
    SAIDA.write_text(json.dumps(conteudo, ensure_ascii=False, indent=1), encoding='utf-8')
    total = sum(len(v['atividades']) for v in dados.values())
    print(f'{len(dados)} NIC e {total} atividades gravadas em {SAIDA}')
