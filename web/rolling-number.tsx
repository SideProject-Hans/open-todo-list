import { motion } from 'motion/react';

const digits = Array.from({ length: 10 }, (_, i) => i);

export function RollingNumber({ value }: { value: number }) {
  const text = String(value);
  return (
    <span className="inline-flex h-5 overflow-hidden font-mono text-sm leading-5 tabular-nums">
      <span className="sr-only">{text}</span>
      {Array.from(text, (digit, index) => (
        <motion.span key={text.length - index} aria-hidden className="flex h-fit flex-col"
          initial={{ y: '0%' }} animate={{ y: `-${Number(digit) * 10}%` }}
          transition={{ duration: 0.36, ease: 'easeOut' }}>
          {digits.map(n => <span key={n}>{n}</span>)}
        </motion.span>
      ))}
    </span>
  );
}
