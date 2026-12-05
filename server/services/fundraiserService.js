const refreshInterval = 20_000;
const screenUrl = getScreenUrl(process.env.FUNDRAISER_URL);
let lastStats = null;
let stale = false;
let nextRefreshAt = 0;
let refreshPromise = null;

function getScreenUrl(value) {
  if (!value) return null;

  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
      throw new Error('Expected a public fundraiser URL');
    }

    url.search = '';
    url.hash = '';
    url.pathname = url.pathname.replace(/\/+$/, '');
    if (!url.pathname.endsWith('/screen')) url.pathname += '/screen';
    return url;
  } catch {
    console.warn('Invalid FUNDRAISER_URL. The standard fourth ad will be used.');
    return null;
  }
}

function parseAmount(text) {
  const amount = text.replace(/&nbsp;|&#160;|&#xA0;/gi, ' ').trim()
    .match(/^(\d+(?:[.\s]\d{3})*(?:,\d{1,2})?)\s*kr\.$/i);
  return amount ? Number(amount[1].replace(/[.\s]/g, '').replace(',', '.')) : NaN;
}

function parseScreenStats(html) {
  // BetterNow's public TV view groups the Danish collected and target amounts in this heading.
  const heading = html.match(/<h3\b[^>]*\bclass=["'][^"']*\bscreencast__progress-title\b[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i)?.[1];
  const amounts = heading?.match(/<span\b[^>]*>([^<]+)<\/span>\s+indsamlet af\s+<strong\b[^>]*>([^<]+)<\/strong>/i);
  if (!amounts) throw new Error('Fundraiser totals were missing');

  const collected = parseAmount(amounts[1]);
  const goal = parseAmount(amounts[2]);
  if (!Number.isFinite(collected) || !Number.isFinite(goal) || goal <= 0) {
    throw new Error('Invalid fundraiser totals');
  }

  return { collected, goal, percent: Math.floor(100 * collected / goal) };
}

async function refreshStats() {
  try {
    const response = await fetch(screenUrl, {
      headers: { Accept: 'text/html', 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(8_000)
    });
    if (!response.ok) throw new Error(`Fundraiser returned HTTP ${response.status}`);

    lastStats = parseScreenStats(await response.text());
    stale = false;
  } catch {
    if (!stale) console.warn('Could not refresh fundraiser totals.');
    stale = true;
  } finally {
    nextRefreshAt = Date.now() + refreshInterval;
    refreshPromise = null;
  }
}

async function getFundraiser() {
  if (!screenUrl) return { enabled: false };

  if (Date.now() >= nextRefreshAt) {
    refreshPromise ||= refreshStats();
    await refreshPromise;
  }

  return { enabled: true, stats: lastStats, stale };
}

module.exports = { getFundraiser };
