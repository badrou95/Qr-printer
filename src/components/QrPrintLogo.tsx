import React from 'react';

interface LogoProps {
  size?: number;
  withWordmark?: boolean;
  darkSurface?: boolean;
  className?: string;
}

export const QrPrintLogo: React.FC<LogoProps> = ({
  size = 32,
  withWordmark = true,
  darkSurface = false,
  className = '',
}) => {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="40" height="40" rx="10" fill="#2563EB" />
        {/* Top-left QR finder */}
        <rect x="7.5" y="7.5" width="10.5" height="10.5" rx="2.2" fill="white" />
        <rect x="10.5" y="10.5" width="4.5" height="4.5" rx="1" fill="#2563EB" />
        {/* Top-right QR finder */}
        <rect x="22" y="7.5" width="10.5" height="10.5" rx="2.2" fill="white" />
        <rect x="25" y="10.5" width="4.5" height="4.5" rx="1" fill="#2563EB" />
        {/* Bottom-left QR finder */}
        <rect x="7.5" y="22" width="10.5" height="10.5" rx="2.2" fill="white" />
        <rect x="10.5" y="25" width="4.5" height="4.5" rx="1" fill="#2563EB" />
        {/* Bottom-right printed document sheet */}
        <path
          d="M22 22H32.5V29.5C32.5 31.1569 31.1569 32.5 29.5 32.5H24.5C23.1193 32.5 22 31.3807 22 30V22Z"
          fill="white"
        />
        <rect x="24.2" y="24.5" width="6.1" height="1.6" rx="0.8" fill="#2563EB" />
        <rect x="24.2" y="27.8" width="4.2" height="1.6" rx="0.8" fill="#0D9488" />
      </svg>
      {withWordmark && (
        <span
          className={`font-display text-lg font-bold tracking-tight ${
            darkSurface ? 'text-white' : 'text-slate-900 dark:text-white'
          }`}
        >
          QR Print
        </span>
      )}
    </span>
  );
};
