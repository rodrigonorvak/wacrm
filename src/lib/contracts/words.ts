const UNITS = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const HUNDREDS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

function below1000(n: number): string {
  if (n === 100) return 'cem';
  const parts: string[] = [];
  if (n >= 100) parts.push(HUNDREDS[Math.floor(n / 100)]);
  const rest = n % 100;
  if (rest >= 20) {
    parts.push(TENS[Math.floor(rest / 10)]);
    if (rest % 10) parts.push(UNITS[rest % 10]);
  } else if (rest > 0) {
    parts.push(UNITS[rest]);
  }
  return parts.join(' e ');
}

/** 1600 -> "mil e seiscentos". Up to 999.999.999. */
export function numberInWords(n: number): string {
  if (n === 0) return UNITS[0];
  const groups: { n: number; text: string }[] = [];
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor(n / 1000) % 1000;
  const rest = n % 1000;
  if (millions) groups.push({ n: millions, text: `${below1000(millions)} ${millions === 1 ? 'milhão' : 'milhões'}` });
  if (thousands) groups.push({ n: thousands, text: thousands === 1 ? 'mil' : `${below1000(thousands)} mil` });
  if (rest) groups.push({ n: rest, text: below1000(rest) });
  return groups
    .map((group, i) => {
      if (i === 0) return group.text;
      const joined = i === groups.length - 1 && (group.n < 100 || group.n % 100 === 0);
      return `${joined ? ' e ' : ' '}${group.text}`;
    })
    .join('');
}

/** 1600.5 -> "mil e seiscentos reais e cinquenta centavos". */
export function moneyInWords(value: number): string {
  const total = Math.round(value * 100);
  const reais = Math.floor(total / 100);
  const cents = total % 100;
  const parts: string[] = [];
  if (reais) {
    const of = reais >= 1_000_000 && reais % 1_000_000 === 0 ? 'de ' : '';
    parts.push(`${numberInWords(reais)} ${of}${reais === 1 ? 'real' : 'reais'}`);
  }
  if (cents) parts.push(`${numberInWords(cents)} ${cents === 1 ? 'centavo' : 'centavos'}`);
  return parts.join(' e ') || 'zero reais';
}
