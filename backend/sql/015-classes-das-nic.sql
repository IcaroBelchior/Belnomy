-- Migração 015: classes das NIC conforme a taxonomia da NIC 7ª edição
-- Rode no pgAdmin (Query Tool, banco belnomy), depois da 011. Pode rodar mais de uma vez. Não muda títulos nem definições das NIC.
-- Põe a classe nas 309 NIC da 011 e nas 30 antigas que estavam sem classe, corrige 13 classes antigas que
-- a taxonomia do livro contradiz e passa 4 para a classe principal. Também cria o domínio 6 (Sistemas de saúde) com as
-- classes Z, a e b e tira da tabela de classes as linhas repetidas, sem domínio ou no domínio errado.
-- No PDF da NIC 7ª a tabela da taxonomia sai cortada à direita: as classes D, E, F, J a N e R a T não aparecem.
-- Nessas, a classe vem da faixa de código, porque o livro diz que o código de cada NIC segue a sua classe principal.
-- As do último bloco foram decididas por analogia ou têm dúvida: vale conferir no livro impresso.

-- Domínios que faltavam (o PDF corta a definição do domínio 6)
INSERT INTO nic_dominios (numero, nome, definicao)
SELECT v.numero, v.nome, v.definicao
FROM (VALUES
  (1, 'Fisiológico: básico', 'Cuidados que dão suporte ao funcionamento físico'),
  (2, 'Fisiológico: complexo', 'Cuidados que dão suporte à regulação homeostática'),
  (3, 'Comportamental', 'Cuidados que dão suporte ao funcionamento psicossocial e facilitam mudanças no estilo de vida'),
  (4, 'Segurança', 'Cuidados que dão suporte à proteção contra danos'),
  (5, 'Família', 'Cuidados que dão suporte à família'),
  (6, 'Sistemas de saúde', NULL),
  (7, 'Comunidade', 'Cuidados que dão suporte à saúde da comunidade')
) AS v(numero, nome, definicao)
WHERE NOT EXISTS (SELECT 1 FROM nic_dominios d WHERE d.numero = v.numero);

-- As 30 classes do livro, com o domínio de cada uma (o PDF corta a definição das classes Y e b)
CREATE TEMP TABLE IF NOT EXISTS classes_nic_livro (letra CHAR(1), dominio INT, nome VARCHAR(100), definicao TEXT);
TRUNCATE classes_nic_livro;
INSERT INTO classes_nic_livro (letra, dominio, nome, definicao) VALUES
  ('A', 1, 'Controle da atividade e do exercício', 'Intervenções para organizar ou auxiliar as atividades físicas e a conservação e o gasto de energia'),
  ('B', 1, 'Controle da eliminação', 'Intervenções para estabelecer e manter padrões regulares de eliminação intestinal e urinária e controlar complicações provenientes de padrões alterados'),
  ('C', 1, 'Controle da imobilidade', 'Intervenções para controlar restrições do movimento corporal e as sequelas'),
  ('D', 1, 'Suporte nutricional', 'Intervenções para modificar ou manter o estado nutricional'),
  ('E', 1, 'Promoção do conforto físico', 'Intervenções para promover o conforto utilizando técnicas físicas'),
  ('F', 1, 'Facilitação do autocuidado', 'Intervenções para proporcionar ou auxiliar as atividades de rotina da vida diária'),
  ('G', 2, 'Controle eletrolítico e acidobásico', 'Intervenções para regular o equilíbrio eletrolítico/acidobásico e prevenir complicações'),
  ('H', 2, 'Controle de medicamentos', 'Intervenções para facilitar os efeitos desejados dos agentes farmacológicos'),
  ('I', 2, 'Controle neurológico', 'Intervenções para aprimorar a função neurológica'),
  ('J', 2, 'Cuidados perioperatórios', 'Intervenções para proporcionar cuidados antes, durante e imediatamente após as cirurgias'),
  ('K', 2, 'Controle respiratório', 'Intervenções para promover a permeabilidade das vias aéreas e a troca de gases'),
  ('L', 2, 'Controle da pele/lesões', 'Intervenções para manter ou restaurar a integridade tissular'),
  ('M', 2, 'Termorregulação', 'Intervenções para manter a temperatura corporal dentro de uma variação de normalidade'),
  ('N', 2, 'Controle da perfusão tissular', 'Intervenções para otimizar a circulação de sangue e líquidos para os tecidos'),
  ('O', 3, 'Terapia comportamental', 'Intervenções para reforçar ou promover comportamentos desejáveis ou alterar comportamentos indesejáveis'),
  ('P', 3, 'Terapia cognitiva', 'Intervenções para reforçar ou promover o funcionamento cognitivo desejável ou alterar o funcionamento cognitivo indesejável'),
  ('Q', 3, 'Melhora da comunicação', 'Intervenções para facilitar o envio e a recepção de mensagens verbais e não verbais'),
  ('R', 3, 'Assistência no enfrentamento', 'Intervenções para auxiliar o outro a fortalecer seus pontos fortes, adaptar-se a mudanças de funções ou alcançar um nível mais alto de funcionamento'),
  ('S', 3, 'Educação do paciente', 'Intervenções para facilitar a aprendizagem'),
  ('T', 3, 'Promoção do conforto psicológico', 'Intervenções para promover o conforto, utilizando técnicas psicológicas'),
  ('U', 4, 'Controle de crises', 'Intervenções para fornecer ajuda imediata em crises psicológicas e fisiológicas'),
  ('V', 4, 'Controle de riscos', 'Intervenções para iniciar atividades de redução de riscos e manter a monitoração de risco ao longo do tempo'),
  ('W', 5, 'Cuidados na gestação e no nascimento de filhos', 'Intervenções para auxiliar no preparo para o parto e controle das mudanças psicológicas e fisiológicas antes, durante e imediatamente depois do parto'),
  ('X', 5, 'Cuidados na criação de filhos', 'Intervenções para auxiliar na criação de filhos'),
  ('Y', 5, 'Cuidados ao longo da vida', NULL),
  ('Z', 6, 'Mediação do sistema de saúde', 'Intervenções para facilitar a interface entre o paciente/família e o sistema de cuidados à saúde'),
  ('a', 6, 'Controle do sistema de saúde', 'Intervenções para fornecer e aprimorar os serviços de apoio para prestação de cuidados'),
  ('b', 6, 'Controle das informações', NULL),
  ('c', 7, 'Promoção da saúde da comunidade', 'Intervenções para promover a saúde de toda a comunidade'),
  ('d', 7, 'Controle de riscos da comunidade', 'Intervenções para auxiliar na detecção ou na prevenção de riscos à saúde de toda a comunidade');

INSERT INTO nic_classes (dominio_id, letra, nome, definicao)
SELECT d.id, t.letra, t.nome, t.definicao
FROM classes_nic_livro t
JOIN nic_dominios d ON d.numero = t.dominio
WHERE NOT EXISTS (SELECT 1 FROM nic_classes c WHERE c.dominio_id = d.id AND c.letra = t.letra);

-- A linha que vale para cada classe: a de menor id no domínio do livro
CREATE TEMP TABLE IF NOT EXISTS classe_certa (letra CHAR(1), id INT);
TRUNCATE classe_certa;
INSERT INTO classe_certa (letra, id)
SELECT t.letra, min(c.id)
FROM classes_nic_livro t
JOIN nic_dominios d ON d.numero = t.dominio
JOIN nic_classes c ON c.dominio_id = d.id AND c.letra = t.letra
GROUP BY t.letra;

-- NIC ligadas a linhas repetidas, sem domínio ou no domínio errado (como Termorregulação no domínio 1) passam para a linha que vale
UPDATE intervencoes i SET classe_id = cc.id
FROM nic_classes c
JOIN classe_certa cc ON cc.letra = c.letra
WHERE i.classe_id = c.id AND c.id <> cc.id;

DELETE FROM nic_classes c
USING classe_certa cc
WHERE cc.letra = c.letra AND c.id <> cc.id
  AND NOT EXISTS (SELECT 1 FROM intervencoes i WHERE i.classe_id = c.id);

-- Definições das classes como no livro, onde o PDF traz o texto inteiro
UPDATE nic_classes c SET definicao = t.definicao
FROM classe_certa cc
JOIN classes_nic_livro t ON t.letra = cc.letra
WHERE c.id = cc.id AND t.definicao IS NOT NULL AND c.definicao IS DISTINCT FROM t.definicao;

-- Classe de cada NIC
UPDATE intervencoes i SET classe_id = cc.id
FROM (VALUES
  -- Conferidas na taxonomia do livro (quando a NIC aparece em duas classes, fica na principal, a da faixa do código)
  ('0202', 'A'), ('0226', 'A'), ('0412', 'B'), ('0440', 'B'), ('0460', 'B'), ('0470', 'B'), ('0480', 'B'), ('0490', 'B'), ('0550', 'B'), ('0612', 'B'),
  ('0630', 'B'), ('0640', 'B'), ('0740', 'C'), ('0762', 'C'), ('0764', 'C'), ('0844', 'I'), ('0846', 'C'), ('0910', 'C'), ('0940', 'C'), ('0970', 'C'),
  ('1052', 'X'), ('1200', 'D'), ('1806', 'F'), ('1875', 'W'), ('1910', 'G'), ('1912', 'G'), ('1913', 'G'), ('1914', 'G'), ('1920', 'G'), ('2000', 'G'),
  ('2001', 'G'), ('2002', 'G'), ('2003', 'G'), ('2004', 'G'), ('2005', 'G'), ('2020', 'G'), ('2080', 'G'), ('2100', 'G'), ('2130', 'G'), ('2150', 'G'),
  ('2214', 'H'), ('2240', 'H'), ('2260', 'H'), ('2280', 'H'), ('2300', 'H'), ('2301', 'H'), ('2303', 'H'), ('2304', 'H'), ('2308', 'H'), ('2310', 'H'),
  ('2311', 'H'), ('2312', 'H'), ('2313', 'H'), ('2315', 'H'), ('2316', 'H'), ('2317', 'H'), ('2318', 'H'), ('2319', 'H'), ('2320', 'H'), ('2380', 'H'),
  ('2390', 'H'), ('2395', 'H'), ('2400', 'H'), ('2540', 'I'), ('2590', 'I'), ('2680', 'I'), ('2690', 'I'), ('2760', 'I'), ('2880', 'J'), ('2920', 'J'),
  ('3000', 'J'), ('3540', 'V'), ('3840', 'M'), ('4021', 'N'), ('4026', 'N'), ('4054', 'N'), ('4095', 'N'), ('4232', 'N'), ('4270', 'N'), ('4320', 'O'),
  ('4330', 'O'), ('4340', 'O'), ('4352', 'O'), ('4356', 'O'), ('4380', 'O'), ('4390', 'O'), ('4400', 'O'), ('4410', 'O'), ('4420', 'O'), ('4430', 'O'),
  ('4490', 'O'), ('4500', 'O'), ('4510', 'O'), ('4512', 'O'), ('4516', 'O'), ('4640', 'P'), ('4680', 'P'), ('4740', 'P'), ('4974', 'Q'), ('4978', 'Q'),
  ('5000', 'Q'), ('5020', 'Q'), ('5210', 'R'), ('5242', 'R'), ('5246', 'D'), ('5247', 'W'), ('5250', 'R'), ('5294', 'W'), ('5562', 'S'), ('5612', 'S'),
  ('5634', 'S'), ('5640', 'S'), ('5641', 'S'), ('5642', 'S'), ('5643', 'S'), ('5645', 'S'), ('5646', 'S'), ('5647', 'S'), ('5648', 'S'), ('5655', 'S'),
  ('5656', 'S'), ('5657', 'S'), ('5660', 'S'), ('5661', 'S'), ('5662', 'S'), ('5665', 'S'), ('5666', 'S'), ('5667', 'S'), ('6140', 'U'), ('6160', 'U'),
  ('6200', 'U'), ('6240', 'U'), ('6260', 'U'), ('6300', 'U'), ('6320', 'U'), ('6362', 'U'), ('6402', 'V'), ('6403', 'V'), ('6404', 'V'), ('6408', 'V'),
  ('6410', 'V'), ('6412', 'V'), ('6420', 'V'), ('6430', 'V'), ('6440', 'V'), ('6460', 'V'), ('6462', 'V'), ('6470', 'V'), ('6480', 'V'), ('6484', 'd'),
  ('6485', 'Z'), ('6486', 'V'), ('6500', 'V'), ('6510', 'V'), ('6520', 'V'), ('6522', 'V'), ('6560', 'V'), ('6570', 'V'), ('6580', 'V'), ('6600', 'V'),
  ('6610', 'V'), ('6614', 'Y'), ('6630', 'V'), ('6648', 'V'), ('6650', 'V'), ('6652', 'd'), ('6656', 'W'), ('6670', 'V'), ('6700', 'W'), ('6720', 'W'),
  ('6750', 'W'), ('6771', 'W'), ('6772', 'W'), ('6784', 'W'), ('6786', 'W'), ('6788', 'W'), ('6834', 'W'), ('6840', 'W'), ('6850', 'W'), ('6860', 'W'),
  ('6870', 'W'), ('6926', 'O'), ('6930', 'W'), ('6950', 'W'), ('6972', 'W'), ('6974', 'W'), ('6982', 'W'), ('7040', 'Y'), ('7104', 'W'), ('7110', 'Y'),
  ('7120', 'Y'), ('7130', 'Y'), ('7160', 'W'), ('7170', 'Y'), ('7200', 'X'), ('7260', 'Y'), ('7280', 'X'), ('7310', 'Z'), ('7320', 'Z'), ('7330', 'Z'),
  ('7370', 'Z'), ('7380', 'Z'), ('7400', 'Z'), ('7410', 'Z'), ('7440', 'Z'), ('7460', 'Z'), ('7500', 'Z'), ('7560', 'Z'), ('7610', 'a'), ('7630', 'a'),
  ('7680', 'a'), ('7690', 'a'), ('7760', 'a'), ('7820', 'a'), ('7840', 'a'), ('7880', 'a'), ('7886', 'W'), ('7910', 'b'), ('7920', 'b'), ('7960', 'b'),
  ('7970', 'b'), ('8020', 'b'), ('8100', 'b'), ('8180', 'b'), ('8190', 'b'), ('8272', 'X'), ('8510', 'c'), ('8550', 'c'), ('8700', 'c'), ('8750', 'c'),
  ('8810', 'd'), ('8820', 'd'), ('8840', 'd'), ('9050', 'd'),
  -- Classes cortadas no PDF: pela faixa de código da classe principal
  ('1020', 'D'), ('1030', 'D'), ('1050', 'D'), ('1056', 'D'), ('1080', 'D'), ('1100', 'D'), ('1120', 'D'), ('1240', 'D'), ('1260', 'D'), ('1320', 'E'),
  ('1330', 'E'), ('1340', 'E'), ('1380', 'E'), ('1415', 'E'), ('1440', 'E'), ('1480', 'E'), ('1540', 'E'), ('1570', 'E'), ('1610', 'F'), ('1620', 'F'),
  ('1640', 'F'), ('1650', 'F'), ('1660', 'F'), ('1670', 'F'), ('1680', 'F'), ('1720', 'F'), ('1750', 'F'), ('1805', 'F'), ('2860', 'J'), ('2865', 'J'),
  ('2870', 'J'), ('3120', 'K'), ('3180', 'K'), ('3270', 'K'), ('3300', 'K'), ('3302', 'K'), ('3420', 'L'), ('3460', 'L'), ('3480', 'L'), ('3550', 'L'),
  ('3582', 'L'), ('3583', 'L'), ('3584', 'L'), ('3590', 'L'), ('3620', 'L'), ('3661', 'L'), ('3662', 'L'), ('3680', 'L'), ('4022', 'N'), ('4024', 'N'),
  ('4028', 'N'), ('4030', 'N'), ('4035', 'N'), ('4046', 'N'), ('4062', 'N'), ('4064', 'N'), ('4090', 'N'), ('4091', 'N'), ('4092', 'N'), ('4096', 'N'),
  ('4104', 'N'), ('4106', 'N'), ('4140', 'N'), ('4150', 'N'), ('4190', 'N'), ('4200', 'N'), ('4210', 'N'), ('4220', 'N'), ('4235', 'N'), ('4238', 'N'),
  ('4240', 'N'), ('4250', 'N'), ('4254', 'N'), ('4256', 'N'), ('4258', 'N'), ('5240', 'R'), ('5280', 'R'), ('5300', 'R'), ('5320', 'R'), ('5350', 'R'),
  ('5410', 'R'), ('5422', 'R'), ('5430', 'R'), ('5450', 'R'), ('5460', 'R'), ('5470', 'R'), ('5580', 'S'), ('5603', 'S'), ('5604', 'S'), ('5610', 'S'),
  ('5614', 'S'), ('5618', 'S'), ('5620', 'S'), ('5622', 'S'), ('5624', 'S'), ('5820', 'T'), ('5840', 'T'), ('5860', 'T'), ('5880', 'T'), ('5900', 'T'),
  ('5920', 'T'), ('5922', 'T'), ('5960', 'T'), ('6000', 'T'),
  -- Correções de classes antigas: a taxonomia do livro não lista a NIC na classe em que estava, ou ela estava na classe secundária
  ('0221', 'A'), ('0222', 'A'), ('0224', 'A'), ('1804', 'F'), ('5520', 'S'), ('5540', 'S'), ('5616', 'S'), ('6450', 'V'), ('6710', 'X'), ('6820', 'X'),
  ('8300', 'X'), ('8340', 'X'),
  -- Conferir no livro impresso: 1860 Terapia de deglutição; 1870 Cuidados com cateteres/drenos; 1872 Cuidados com drenos: torácico; 1874 Cuidados com cateteres: gastrintestinal; 3902 Regulação da temperatura: perioperatória; 6482 Controle do ambiente: conforto
  ('1860', 'F'), ('1870', 'F'), ('1872', 'K'), ('1874', 'D'), ('3902', 'M'), ('6482', 'E')
) AS v(codigo, letra)
JOIN classe_certa cc ON cc.letra = v.letra
WHERE i.codigo = v.codigo AND i.classe_id IS DISTINCT FROM cc.id;

-- Conferência 1: NIC ainda sem classe. Deve voltar vazia.
SELECT codigo, titulo FROM intervencoes WHERE classe_id IS NULL ORDER BY codigo;

-- Conferência 2: as 30 classes da taxonomia, uma linha cada, com quantas NIC há em cada uma
SELECT d.numero AS dominio, d.nome AS nome_dominio, c.letra, c.nome AS classe, count(i.id) AS nic
FROM nic_classes c
LEFT JOIN nic_dominios d ON d.id = c.dominio_id
LEFT JOIN intervencoes i ON i.classe_id = c.id
GROUP BY d.numero, d.nome, c.letra, c.nome
ORDER BY d.numero, ascii(c.letra) > 96, c.letra;
