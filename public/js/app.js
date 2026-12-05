// Main application initialization
document.addEventListener('DOMContentLoaded', async () => {
  console.log('Infotavle application starting...');
  enableAutoHideCursor();

  // Check for cache clearing query parameter
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('clear-cache') === 'true') {
    console.log('Cache clearing requested via query string...');
    await clearCache();
  }

  // Initialize components
  const adRotator = new AdRotator('top-ad-display', 15000); // 15 seconds per ad
  const calendarRenderer = new CalendarRenderer('calendar-container');
  const updateManager = new UpdateManager(calendarRenderer, adRotator);

  startFundraiserAd();

  // Start the update manager (loads initial data and schedules updates)
  updateManager.start();

  console.log('Infotavle application initialized');
});

async function clearCache() {
  try {
    const response = await fetch('/api/clear-cache', {
      method: 'POST'
    });
    const data = await response.json();
    console.log('Cache cleared:', data.message);
  } catch (error) {
    console.error('Error clearing cache:', error);
  }
}

function enableAutoHideCursor() {
  const hideDelay = 3000;
  let hideTimeout = null;

  const showCursorTemporarily = () => {
    document.body.classList.remove('cursor-hidden');
    if (hideTimeout) clearTimeout(hideTimeout);

    hideTimeout = setTimeout(() => {
      document.body.classList.add('cursor-hidden');
    }, hideDelay);
  };

  document.addEventListener('mousemove', showCursorTemporarily, { passive: true });
  document.addEventListener('mousedown', showCursorTemporarily, { passive: true });
  showCursorTemporarily();
}
