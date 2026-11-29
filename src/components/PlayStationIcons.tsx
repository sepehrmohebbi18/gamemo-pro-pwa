import type { StationStatus } from '../types/domain';

export function PlayStationLogo({ className = 'ps-logo' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 24" fill="currentColor" aria-label="PlayStation">
      <path d="M13.9 2.1v13.6c0 .6.3 1 .9 1.2l2.9.8V6.2c0-1.4-.6-2.2-1.8-2.6l-2-.5zm-1.4 17.6c-2.9-.8-5.7-.5-8.2.8l-1.9 1c-.6.3-.5.6.2.8 2.3.7 5.6.7 9.4-.2 2.9-.7 5.9-.7 8.4-.1.8.2 1.1-.1.5-.5l-1.9-1c-2.3-1.2-4.9-1.6-7.5-.8zm14.9-6.4c-2.4-1.3-5.4-1.7-8.3-1v3.4c2.6-.6 5-.4 6.9.5 1.1.5 1.1 1.1-.1 1.5l-1.6.5v2.1l3.4-.9c2.5-.7 2.4-3.4-.3-5.1zM8.6 5.4L5.4 3.9v13.9l3.2 1V5.4z" />
    </svg>
  );
}

export function TriangleShapeIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 4l9 16H3z" />
    </svg>
  );
}

export function CircleShapeIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
    </svg>
  );
}

export function SquareShapeIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </svg>
  );
}

export function CrossShapeIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function StationStatusBadge({ status }: { status: StationStatus }) {
  if (status === 'OPEN_TIME' || status === 'PREPAID_LIMITED') {
    return (
      <span className="status-pill st-busy">
        <TriangleShapeIcon />
        {status === 'PREPAID_LIMITED' ? 'زمان‌دار' : 'در حال بازی'}
      </span>
    );
  }
  if (status === 'PAUSED') {
    return (
      <span className="status-pill st-res">
        <TriangleShapeIcon />
        متوقف‌شده
      </span>
    );
  }
  if (status === 'TIME_UP_GRACE') {
    return (
      <span className="status-pill st-grace">
        <TriangleShapeIcon />
        اتمام وقت
      </span>
    );
  }
  if (status === 'RESERVED') {
    return (
      <span className="status-pill st-res">
        <SquareShapeIcon />
        رزرو شده
      </span>
    );
  }
  if (status === 'CLOSED') {
    return (
      <span className="status-pill st-off">
        <CrossShapeIcon />
        بسته
      </span>
    );
  }
  return (
    <span className="status-pill st-free">
      <CircleShapeIcon />
      آزاد
    </span>
  );
}
