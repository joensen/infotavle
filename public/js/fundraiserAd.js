function startFundraiserAd() {
  const ad = document.getElementById('fundraiser-ad');
  const staticAd = document.getElementById('static-ad-4');
  const neighboringAds = [3, 2, 1].map(slot => document.getElementById(`static-ad-${slot}`));
  const artwork = ad.querySelector('.fundraiser-art');
  const ring = ad.querySelector('.fundraiser-ring');
  const collected = document.getElementById('fundraiser-collected');
  const percent = document.getElementById('fundraiser-percent');
  const goal = document.getElementById('fundraiser-goal');
  const target = document.getElementById('fundraiser-target');
  const status = document.getElementById('fundraiser-status');
  const numberFormat = new Intl.NumberFormat('da-DK', { useGrouping: 'always' });
  const refreshInterval = 30_000;

  function matchAdAspectRatio() {
    const neighbor = neighboringAds.find(image => image.naturalWidth && image.naturalHeight);
    if (neighbor) {
      ad.style.setProperty('--fundraiser-aspect-ratio', `${neighbor.naturalWidth} / ${neighbor.naturalHeight}`);
    } else {
      ad.style.removeProperty('--fundraiser-aspect-ratio');
    }
  }

  neighboringAds.forEach(image => {
    image.addEventListener('load', matchAdAspectRatio);
    image.addEventListener('error', matchAdAspectRatio);
  });
  matchAdAspectRatio();

  function showUnavailable() {
    status.textContent = goal.hidden ? 'Beløb midlertidigt utilgængeligt' : 'Viser senest hentede beløb';
  }

  async function refresh() {
    try {
      const response = await fetch('/api/fundraiser', {
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000)
      });
      if (!response.ok) throw new Error('Fundraiser request failed');
      const { enabled, stats, stale } = await response.json();

      if (!enabled) {
        ad.hidden = true;
        staticAd.hidden = false;
        return;
      }
      if (!artwork.hasAttribute('src')) artwork.src = 'images/fundraiser-uganda.jpg';
      staticAd.hidden = true;
      ad.hidden = false;

      if (!stats) {
        showUnavailable();
        return;
      }

      const amount = `${numberFormat.format(stats.collected)} kr.`;
      const progress = `${numberFormat.format(stats.percent)} %`;
      collected.textContent = amount;
      percent.textContent = progress;
      target.textContent = `${numberFormat.format(stats.goal)} kr.`;
      goal.hidden = false;
      ring.style.setProperty('--fundraiser-progress', `${Math.min(stats.percent, 100)}%`);
      status.textContent = stale ? 'Viser senest hentede beløb' : '';
    } catch (error) {
      showUnavailable();
    } finally {
      setTimeout(refresh, refreshInterval);
    }
  }

  refresh();
}
