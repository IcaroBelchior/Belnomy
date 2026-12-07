const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const normalizarEmail = (email) => String(email || '').trim().toLowerCase();

// Devolve a mensagem de erro da senha, ou null se ela for válida.
function validarSenha(senha) {
  const s = String(senha || '');
  if (s.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (Buffer.byteLength(s, 'utf8') > 72) return 'A senha pode ter no máximo 72 caracteres.';
  if (!/[A-Za-zÀ-ÿ]/.test(s) || !/\d/.test(s)) return 'A senha precisa ter letras e números.';
  return null;
}

// Limpa o nome e devolve { erro, nome }.
function validarNome(nome) {
  const limpo = String(nome || '').trim().replace(/\s+/g, ' ');
  if (limpo.length < 2 || limpo.length > 100) return { erro: 'Informe seu nome (2 a 100 caracteres).', nome: limpo };
  if (/[\uFFFD\u0000-\u001F\u007F]/.test(limpo)) return { erro: 'O nome contém caracteres inválidos. Envie o texto em UTF-8.', nome: limpo };
  return { erro: null, nome: limpo };
}

// Valida os campos do cadastro e devolve { erros, dados }.
function validarCadastro({ nome, email, senha }) {
  const erros = {};
  const n = validarNome(nome);
  const emailLimpo = normalizarEmail(email);
  if (n.erro) erros.nome = n.erro;
  if (!EMAIL_RE.test(emailLimpo) || emailLimpo.length > 255) erros.email = 'Informe um e-mail válido.';
  const erroSenha = validarSenha(senha);
  if (erroSenha) erros.senha = erroSenha;
  return { erros, dados: { nome: n.nome, email: emailLimpo, senha: String(senha || '') } };
}

module.exports = { validarCadastro, validarSenha, validarNome, normalizarEmail, EMAIL_RE };
