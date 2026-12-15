import { useState } from 'react';

export const BRAND_NAME = 'Vespera';
export const BRAND_LOGO_SRC = '/src/assets/images/vespera_brand_logo_1797347969151.jpg';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

export function BrandLogo({ size = 'md', showWordmark = true }: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const iconSizeClass =
    size === 'sm' ? 'w-7 h-7 rounded-md' : size === 'lg' ? 'w-11 h-11 rounded-xl' : 'w-8 h-8 rounded-lg';

  const textSizeClass =
    size === 'sm' ? 'text-xl' : size === 'lg' ? 'text-3xl' : 'text-2xl';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      {!imgFailed ? (
        <img
          src={BRAND_LOGO_SRC}
          alt={BRAND_NAME}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`${iconSizeClass} object-cover border border-[#C9A461]/30 bg-[#09090B] shrink-0`}
        />
      ) : (
        <span
          className={`${iconSizeClass} inline-flex items-center justify-center border border-[#C9A461]/40 bg-[#121216] text-[#DEC086] font-editorial font-semibold text-base shrink-0`}
          aria-hidden="true"
        >
          V
        </span>
      )}
      {showWordmark && (
        <span
          className={`font-editorial ${textSizeClass} font-semibold tracking-tight text-zinc-100 leading-none`}
        >
          {BRAND_NAME}
        </span>
      )}
    </span>
  );
}
