import React from 'react';

interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'light' | 'dark';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'w-7 h-7',
  sm: 'w-8 h-8',
  md: 'w-10 h-10 sm:w-11 sm:h-11',
  lg: 'w-12 h-12',
  xl: 'w-16 h-16',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  variant = 'light',
  className = '',
}) => {
  const useLarge = size === 'lg' || size === 'xl';
  const src = useLarge ? '/brand/logo-elite-cv-192.png?v=3' : '/brand/logo-elite-cv-96.png?v=3';
  const srcSet = useLarge
    ? '/brand/logo-elite-cv-192.png?v=3 1x, /brand/logo-elite-cv-512.png?v=3 2x'
    : '/brand/logo-elite-cv-96.png?v=3 1x, /brand/logo-elite-cv-192.png?v=3 2x';

  const frameClass =
    variant === 'dark'
      ? 'bg-black ring-1 ring-[#C9A24D]/55 shadow-sm'
      : 'bg-black border border-[#C9A24D]/50 shadow-2xs';

  return (
    <span
      className={`inline-flex items-center justify-center rounded-xl overflow-hidden shrink-0 p-[2px] ${frameClass} ${SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src={src}
        srcSet={srcSet}
        alt="Logo Elite CV"
        className="w-full h-full object-contain rounded-[10px] select-none"
        draggable={false}
      />
    </span>
  );
};
