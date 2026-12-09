import { useQuery } from '../lib/hooks';
import { useT } from '../lib/i18n';
import { price } from '../lib/format';
import type { CropPrice } from '../lib/types';

/** The market's chalkboard: what each crop actually sold for, beside what sellers are asking today. */
export function PriceBoard({ county }: { county?: string }) {
  const { t } = useT();
  const { data, loading, error } = useQuery<CropPrice[]>(`/market/prices${county ? `?county=${encodeURIComponent(county)}` : ''}`);

  return (
    <section className="board" aria-label={t('board.title')}>
      <h2>{t('board.title')}</h2>
      <div className="board-head" aria-hidden="true">
        <span />
        <span>{t('board.sold')}</span>
        <span>{t('board.asking')}</span>
      </div>
      {loading && !data && (
        <p className="board-dim" style={{ paddingBlock: 18 }}>
          Loading prices…
        </p>
      )}
      {error && (
        <p className="board-dim" style={{ paddingBlock: 18 }}>
          Prices could not load right now.
        </p>
      )}
      {data && data.length === 0 && (
        <p className="board-dim" style={{ paddingBlock: 18 }}>
          No produce has been listed yet. Prices will appear here as soon as farmers list and sell.
        </p>
      )}
      {data?.slice(0, 7).map((p) => (
        <div className="board-row" key={p.crop} role="group" aria-label={p.crop}>
          <span className="board-crop">{p.crop}</span>
          <span className="board-price" data-label={t('board.sold')}>
            {p.soldAvgPerKg ? (
              <>
                {price(p.soldAvgPerKg)}
                <small>
                  {' '}
                  /kg, {p.sales} {p.sales === 1 ? 'sale' : 'sales'}
                </small>
              </>
            ) : (
              <span className="board-dim" style={{ fontFamily: 'var(--font-body)', fontSize: '0.95rem' }}>
                {t('board.none')}
              </span>
            )}
          </span>
          <span className="board-ask" data-label={t('board.asking')}>
            {p.lowestAskPerKg ? (
              p.lowestAskPerKg === p.highestAskPerKg ? (
                price(p.lowestAskPerKg)
              ) : (
                `${price(p.lowestAskPerKg)} to ${price(p.highestAskPerKg!)}`
              )
            ) : (
              <span className="board-dim">None listed</span>
            )}
          </span>
        </div>
      ))}
      <p className="board-note">{t('board.note')}</p>
    </section>
  );
}
