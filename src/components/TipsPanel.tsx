import type { CSSProperties } from 'react';
import type { Tip } from '../domain/advice';
import { TONE_COLOR } from '../theme/tokens';

/** 综合各项读数给出的几条提示，最重要的排在最前。 */
export function TipsPanel({ tips }: { tips: readonly Tip[] }) {
  return (
    <section className="panel tips" aria-live="polite">
      <header className="panel__header">
        <h2>今日提示</h2>
      </header>
      <ul className="tips__list">
        {tips.map((tip) => (
          <li key={tip.text} className="tips__item" style={{ '--tone': TONE_COLOR[tip.tone] } as CSSProperties}>
            <span className="tips__topic">{tip.topic}</span>
            <span className="tips__text">{tip.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
