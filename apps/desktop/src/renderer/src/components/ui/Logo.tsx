import { APP_MARK, appMarkEyes } from '@appubot/chat-core';
import appIcon from '../../assets/app-icon.png';
import { cn } from './cn';

/** AppuBot's app icon (Appu: the orange tile with two white eyes; `scripts/make-icon.mjs` renders it from the Icon Composer bundle). */
export function Logo({ size = 40, className }: { size?: number; className?: string }) {
  return <img src={appIcon} width={size} height={size} alt="AppuBot" draggable={false} className={className} />;
}

/**
 * AppuBot's mark (chat-core `APP_MARK`: the app icon's two white pill eyes), drawn edge to edge over whatever fill
 * sits behind it: a team's tile wears it on the team's colour. Vector, so it stays crisp at any size; under 24 px the
 * eyes are drawn a little bolder.
 */
export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox={`0 0 ${APP_MARK.size} ${APP_MARK.size}`} width={size} height={size} className={className} aria-hidden>
      {appMarkEyes(size).map((e) => <rect key={e.x} x={e.x} y={e.y} width={e.w} height={e.h} rx={e.r} fill={APP_MARK.eyeColor} />)}
    </svg>
  );
}

/** the app icon's orange, flat: the middle of the tile's top-to-bottom run (make-icon.mjs) */
const FLAT_ORANGE = '#F28327';

/**
 * The app icon drawn flat: the same rounded tile and eyes (`LogoMark`) on one solid orange, with no gloss, gradient,
 * highlight or shadow, for small places that sit among line icons (the sidebar's rail).
 */
export function FlatLogo({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <span aria-hidden className={cn('squircle flex shrink-0 overflow-hidden rounded-[23%]', className)} style={{ width: size, height: size, background: FLAT_ORANGE }}>
      <LogoMark size={size} />
    </span>
  );
}
