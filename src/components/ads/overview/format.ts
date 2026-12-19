const whole = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const two = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const count = (value: number) => whole.format(value);
export const percent = (value: number) => `${(value < 10 ? two : one).format(value)}%`;

const formats = new Map<string, Intl.NumberFormat>();
export function cash(value: number, currency: string, cents = value < 100) {
  const key = `${currency}${cents}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency,
      ...(cents ? {} : { maximumFractionDigits: 0 }),
    });
    formats.set(key, format);
  }
  return format.format(value);
}
