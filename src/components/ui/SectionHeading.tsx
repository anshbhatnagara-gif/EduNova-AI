import type { ReactNode } from 'react';
import { Badge } from './Badge';

interface SectionHeadingProps {
  eyebrow: string;
  eyebrowIcon?: ReactNode;
  title: string;
  description: string;
  align?: 'center' | 'left';
  className?: string;
}

export function SectionHeading({
  eyebrow,
  eyebrowIcon,
  title,
  description,
  align = 'center',
  className = '',
}: SectionHeadingProps) {
  const alignment =
    align === 'center'
      ? 'mx-auto text-center items-center'
      : 'text-left items-start';

  return (
    <div className={`flex max-w-3xl flex-col gap-4 ${alignment} ${className}`}>
      <Badge icon={eyebrowIcon}>{eyebrow}</Badge>
      <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-[2.65rem] lg:leading-[1.15]">
        {title}
      </h2>
      <p className="text-base leading-relaxed text-slate-300/90 sm:text-lg">
        {description}
      </p>
    </div>
  );
}
