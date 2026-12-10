// Reduz a foto no próprio celular antes do envio (JPEG, ~100–250 KB)
const LIMITE_SERVIDOR = 300 * 1024;   // o bucket recusa acima de 300 KB
const ALVO = 240 * 1024;

async function carregarImagem(arquivo) {
  try {
    return await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
  } catch {
    const url = URL.createObjectURL(arquivo);
    try {
      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Não foi possível abrir a foto.'));
        img.src = url;
      });
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
  }
}

function paraBlob(canvas, qualidade) {
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', qualidade));
}

export async function reduzirFoto(arquivo, maxLado = 1280) {
  const img = await carregarImagem(arquivo);
  const largura = img.width, altura = img.height;
  if (!largura || !altura) throw new Error('Foto inválida.');
  let lado = maxLado, qualidade = 0.72, blob = null;
  for (let tentativa = 0; tentativa < 8; tentativa++) {
    const escala = Math.min(1, lado / Math.max(largura, altura));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(largura * escala));
    canvas.height = Math.max(1, Math.round(altura * escala));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    blob = await paraBlob(canvas, qualidade);
    if (blob && blob.type === 'image/jpeg' && blob.size <= ALVO) break;
    if (qualidade > 0.5) qualidade = Math.round((qualidade - 0.1) * 100) / 100;
    else lado = Math.round(lado * 0.8);
  }
  if (img.close) img.close();
  if (!blob || blob.type !== 'image/jpeg' || blob.size > LIMITE_SERVIDOR) {
    throw new Error('Não foi possível reduzir a foto. Tente de novo.');
  }
  return blob;
}
