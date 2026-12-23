import type { BrowserKind } from '../../types/domain';

interface BrowserIconProps {
  browser: BrowserKind;
  size?: number;
  className?: string;
}

export function BrowserIcon({ browser, size = 16, className = '' }: BrowserIconProps) {
  switch (browser) {
    case 'chrome':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#ea4335" />
          <path d="M12 12 L20.66 7 A10 10 0 0 1 12 22 Z" fill="#fbbc04" />
          <path d="M12 12 L12 22 A10 10 0 0 1 3.34 7 Z" fill="#34a853" />
          <path d="M12 7 H20.66 A10 10 0 0 0 3.34 7 L7.67 14.5 Z" fill="#ea4335" />
          <path d="M12 17 L7.67 14.5 L3.34 7 A10 10 0 0 0 12 22 Z" fill="#34a853" />
          <circle cx="12" cy="12" r="4.8" fill="#ffffff" />
          <circle cx="12" cy="12" r="3.6" fill="#1a73e8" />
        </svg>
      );
    case 'chromium':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#3b78e7" />
          <path d="M12 12 L20.66 7 A10 10 0 0 1 12 22 Z" fill="#9cc0f9" />
          <path d="M12 17 L7.67 14.5 L3.34 7 A10 10 0 0 0 12 22 Z" fill="#669df6" />
          <circle cx="12" cy="12" r="4.8" fill="#ffffff" />
          <circle cx="12" cy="12" r="3.6" fill="#1967d2" />
        </svg>
      );
    case 'brave':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
          <path
            d="M12 2.2 L19.2 5.2 L20.6 11.4 L17.6 17.8 L12 21.8 L6.4 17.8 L3.4 11.4 L4.8 5.2 Z"
            fill="#fb542b"
          />
          <path
            d="M12 5.4 L16.2 7.2 L15.4 11.2 L12 13.1 L8.6 11.2 L7.8 7.2 Z"
            fill="#ffffff"
          />
          <path d="M12 13.4 L14.4 14.9 L12 17.5 L9.6 14.9 Z" fill="#ffffff" />
          <path d="M10.1 9.5 L11.4 10.2 L10.3 10.9 Z M13.9 9.5 L12.6 10.2 L13.7 10.9 Z" fill="#fb542b" />
        </svg>
      );
    case 'firefox':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#ff7139" />
          <path
            d="M18.6 7.4 C19.9 10.4 19 14.8 15.8 17.2 C12.4 19.7 7.6 18.8 5.4 15.4 C3.8 12.9 4 9.5 5.8 7.3 C5.3 9.7 6.4 12.2 8.7 13.1 C10.7 13.9 12.8 12.9 13.5 11.2 C14.1 9.8 13.7 8.1 12.6 7.1 C14.7 6.3 17 6.4 18.6 7.4 Z"
            fill="#ffbd4f"
          />
          <circle cx="12.2" cy="12.4" r="4.2" fill="#4f35c2" />
          <path d="M12.2 8.2 A4.2 4.2 0 0 1 16.4 12.4 L12.2 12.4 Z" fill="#754fe0" opacity="0.7" />
        </svg>
      );
    case 'edge':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#0078d4" />
          <path d="M4.5 15.5 C7.2 19.6 13.4 20.6 17.4 17.4 C15.1 17.9 11.8 17 11.4 14.4 C11 11.8 13.6 10.1 16.2 10.9 C18.2 11.5 19.6 13 20.6 14.8 A9.8 9.8 0 0 0 12 2.2 C6.9 2.2 2.7 6.1 2.2 11.1 C2.7 12.9 3.5 14.4 4.5 15.5 Z" fill="#1cc99a" />
          <circle cx="12.5" cy="13.2" r="3.4" fill="#0b5394" opacity="0.55" />
        </svg>
      );
    case 'zen':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#1f2321" />
          <circle cx="12" cy="12" r="6.4" fill="none" stroke="#f4f3ef" strokeWidth="1.9" />
          <circle cx="12" cy="12" r="2.6" fill="#f4f3ef" />
        </svg>
      );
    case 'arc':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#2b2e4a" />
          <path d="M6.5 17.5 C7.5 10.5 12 5.5 17.5 5.5" fill="none" stroke="#ff6b6b" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M9 17.8 C10 13 13 9.5 17.5 9.5" fill="none" stroke="#feca57" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="12.5" cy="15.5" r="2" fill="#f4f3ef" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="none" stroke="#6c6a61" strokeWidth="1.8" />
          <ellipse cx="12" cy="12" rx="4.2" ry="9.5" fill="none" stroke="#6c6a61" strokeWidth="1.5" />
          <line x1="2.5" y1="12" x2="21.5" y2="12" stroke="#6c6a61" strokeWidth="1.5" />
        </svg>
      );
  }
}
